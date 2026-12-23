import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { indianDate, indianDateOf } from '../dates.js';
import { AppError, notFound } from '../errors.js';
import {
  allocateToCharges,
  applyAdvance,
  assertChargeWithinCap,
  chargeBalances,
  centsToMoney,
  moneyToCents,
  postLedger,
  type Money,
} from '../services/fees.js';
import { docPrefix, nextDocumentNumber } from '../services/sequences.js';
import {
  addDueUpdate,
  drawerExpectedCents,
  duplicateKeyName,
  findOpenDrawer,
  getInstitute,
  insertDrawerMovement,
  isDuplicateKey,
  loadFeeAccount,
  moneyString,
  positiveAmount,
} from './fees-shared.js';
import { id, instParams, isoDate } from './params.js';

function dbMoneyCents(value: string | number): number {
  const raw = String(value);
  const match = raw.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!match) throw new Error(`Invalid database money value: ${raw}`);
  const frac = (match[3] ?? '').slice(0, 2).padEnd(2, '0');
  return (Number(match[2]) * 100 + Number(frac)) * (match[1] ? -1 : 1);
}

/** Verified account credit in cents (ledger credit minus debit). Lock the account before calling. */
export async function accountCreditCents(db: Database | Tx, instId: number, accountId: number): Promise<number> {
  const row = await db
    .selectFrom('student_fee_ledger_entries')
    .select([
      sql<string>`COALESCE(SUM(debit_amount), 0)`.as('total_debit'),
      sql<string>`COALESCE(SUM(credit_amount), 0)`.as('total_credit'),
    ])
    .where('institute_id', '=', instId)
    .where('student_fee_account_id', '=', accountId)
    .executeTakeFirstOrThrow();
  return dbMoneyCents(row.total_credit) - dbMoneyCents(row.total_debit);
}

export const decisionOptional = z.object({
  decision_reason: z.string().trim().min(2).max(1000).optional(),
});
export const decisionRequired = z.object({
  decision_reason: z.string().trim().min(2).max(1000),
});
export const cancelBody = z.object({
  reason: z.string().trim().min(2).max(1000).optional(),
});

export const waiverRequestBody = z.object({
  student_fee_account_id: id,
  waiver_type: z.enum(['CONCESSION', 'SCHOLARSHIP', 'HARDSHIP', 'OTHER']),
  scheme_name: z.string().trim().min(1).max(150).nullish(),
  amount: positiveAmount,
  reason: z.string().trim().min(2).max(2000),
  supporting_file_id: id.nullish(),
});

export const adjustmentRequestBody = z.object({
  student_fee_charge_id: id,
  adjustment_type: z.enum(['DEBIT', 'CREDIT']),
  amount: positiveAmount,
  reason: z.string().trim().min(2).max(2000),
});

export const refundRequestBody = z.object({
  student_fee_account_id: id,
  amount: positiveAmount,
  refund_method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']),
  reference_number: z.string().trim().min(1).max(100).nullish(),
  reason: z.string().trim().min(2).max(2000),
});

export const refundPayBody = z.object({
  reference_number: z.string().trim().min(1).max(100).nullish(),
  allocations: z
    .array(z.object({ charge_id: id, amount: positiveAmount }))
    .max(100)
    .optional(),
});

export const reversalRequestBody = z.object({
  original_payment_id: id,
  reason: z.string().trim().min(2).max(2000),
});

/** Whoever asked for a waiver, adjustment, refund or reversal cannot also approve it. */
function assertNotOwnRequest(requestedBy: number | bigint, userId: number): void {
  if (Number(requestedBy) === userId) throw new AppError(403, 'SELF_APPROVAL', 'You made this request, so another person must approve it');
}

/** Money never leaves on one person's word: a request they made and approved alone is paid by someone else. */
function assertNotAlone(row: { requested_by: number; decided_by: number | null }, userId: number): void {
  if (Number(row.requested_by) === userId && Number(row.decided_by) === userId) {
    throw new AppError(403, 'SELF_APPROVAL', 'You requested and approved this alone, so another person must pay it out');
  }
}

/**
 * Reversing a cash payment hands the cash back, so it cannot exceed what the trainee still has with the
 * institute: money received less refunds already paid. A bounced cheque never brought money in, so
 * non-cash reversals only leave the trainee owing it.
 */
async function assertCashStillHeld(db: Database | Tx, instId: number, payment: { student_fee_account_id: number; amount: Money; payment_method: string }): Promise<void> {
  if (payment.payment_method !== 'CASH') return;
  const accountId = Number(payment.student_fee_account_id);
  const paid = await db.selectFrom('fee_payments').select('amount').where('institute_id', '=', instId).where('student_fee_account_id', '=', accountId).where('status', '=', 'POSTED').execute();
  const refunded = await db.selectFrom('fee_refunds').select('amount').where('institute_id', '=', instId).where('student_fee_account_id', '=', accountId).where('status', '=', 'PAID').execute();
  const held = paid.reduce((sum, p) => sum + moneyToCents(p.amount), 0) - refunded.reduce((sum, r) => sum + moneyToCents(r.amount), 0);
  if (moneyToCents(moneyString(payment.amount)) > held) {
    throw new AppError(422, 'PAYMENT_ALREADY_REFUNDED', 'Part of this money was already refunded, so the payment cannot be reversed in cash; refund the rest instead', { held: centsToMoney(held) });
  }
}

const waiverParams = z.object({ orgId: id, instId: id, waiverId: id });
const adjustmentParams = z.object({ orgId: id, instId: id, adjustmentId: id });
const refundParams = z.object({ orgId: id, instId: id, refundId: id });
const reversalParams = z.object({ orgId: id, instId: id, reversalId: id });

export function registerFeeApprovalRoutes(app: FastifyInstance): void {
  // ================= Waivers =================
  app.get('/orgs/:orgId/institutes/:instId/fee-waivers', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const query = z
      .object({
        status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']).optional(),
        account_id: id.optional(),
        student_id: id.optional(),
        date_from: isoDate.optional(),
        date_to: isoDate.optional(),
        q: z.string().trim().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(1000).optional(),
      })
      .parse(request.query);
    let q = app.db
      .selectFrom('fee_waivers as w')
      .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'w.student_fee_account_id').onRef('a.institute_id', '=', 'w.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'w.organization_id'))
      .innerJoin('users as req', 'req.id', 'w.requested_by')
      .leftJoin('users as dec', 'dec.id', 'w.decided_by')
      .selectAll('w')
      .select([
        'a.enrollment_id', 'e.student_id', 's.student_code', 's.full_name as student_name',
        'req.name as requested_by_name', 'dec.name as decided_by_name',
      ])
      .where('w.organization_id', '=', orgId)
      .where('w.institute_id', '=', instId)
      .orderBy('w.id', 'desc')
      .limit(query.limit ?? 200);
    if (query.status) q = q.where('w.status', '=', query.status);
    if (query.account_id) q = q.where('w.student_fee_account_id', '=', query.account_id);
    if (query.student_id) q = q.where('e.student_id', '=', query.student_id);
    if (query.date_from) q = q.where(indianDateOf('w.created_at'), '>=', query.date_from);
    if (query.date_to) q = q.where(indianDateOf('w.created_at'), '<=', query.date_to);
    if (query.q) {
      const term = `%${query.q.replace(/[%_]/g, '\\$&')}%`;
      q = q.where((eb) => eb.or([
        eb('w.waiver_number', 'like', term),
        eb('w.scheme_name', 'like', term),
        eb('s.full_name', 'like', term),
        eb('s.student_code', 'like', term),
      ]));
    }
    return { feeWaivers: await q.execute() };
  });

  app.get('/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId', async (request) => {
    const { orgId, instId, waiverId } = waiverParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const waiver = await app.db
      .selectFrom('fee_waivers as w')
      .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'w.student_fee_account_id').onRef('a.institute_id', '=', 'w.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'w.organization_id'))
      .innerJoin('users as req', 'req.id', 'w.requested_by')
      .leftJoin('users as dec', 'dec.id', 'w.decided_by')
      .selectAll('w')
      .select([
        'a.enrollment_id', 'e.student_id', 's.student_code', 's.full_name as student_name',
        'req.name as requested_by_name', 'dec.name as decided_by_name',
      ])
      .where('w.organization_id', '=', orgId)
      .where('w.institute_id', '=', instId)
      .where('w.id', '=', waiverId)
      .executeTakeFirst();
    if (!waiver) throw notFound('Fee waiver');
    const allocations = await app.db
      .selectFrom('fee_waiver_allocations as wa')
      .innerJoin('student_fee_charges as c', (j) => j.onRef('c.id', '=', 'wa.student_fee_charge_id').onRef('c.institute_id', '=', 'wa.institute_id'))
      .innerJoin('fee_heads as fh', (j) => j.onRef('fh.id', '=', 'c.fee_head_id').onRef('fh.organization_id', '=', 'c.organization_id'))
      .select([
        'wa.id', 'wa.student_fee_charge_id', 'wa.allocated_amount',
        'c.course_year', 'c.description', 'fh.head_code', 'fh.head_name',
      ])
      .where('wa.organization_id', '=', orgId)
      .where('wa.institute_id', '=', instId)
      .where('wa.fee_waiver_id', '=', waiverId)
      .orderBy('wa.id')
      .execute();
    return { feeWaiver: { ...waiver, allocations } };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-waivers', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = waiverRequestBody.parse(request.body);
    const waiverId = await inTransaction(app.db, async (tx) => {
      const account = await loadFeeAccount(tx, orgId, instId, body.student_fee_account_id, true);
      if (account.account_status !== 'OPEN') throw new AppError(422, 'ACCOUNT_CLOSED', 'Cannot request a waiver on a closed fee account');
      if (body.supporting_file_id !== null && body.supporting_file_id !== undefined) {
        const file = await tx
          .selectFrom('files')
          .select('id')
          .where('organization_id', '=', orgId)
          .where('id', '=', body.supporting_file_id)
          .executeTakeFirst();
        if (!file) throw new AppError(422, 'UNKNOWN_FILE', 'Supporting file not found in this organization');
      }
      const balances = await chargeBalances(tx, instId, body.student_fee_account_id);
      const outstanding = balances.reduce((sum, b) => sum + b.outstandingCents, 0);
      const amountCents = moneyToCents(body.amount);
      if (amountCents > outstanding) {
        throw new AppError(422, 'WAIVER_EXCEEDS_OUTSTANDING', 'Waiver amount exceeds the unpaid charges', {
          amount: moneyString(body.amount),
          outstanding: centsToMoney(outstanding),
        });
      }
      const inst = await getInstitute(tx, orgId, instId);
      const date = indianDate();
      const waiverNumber = await nextDocumentNumber(tx, {
        orgId, instId, docType: 'WAIVER', prefix: docPrefix('WVR', inst.mis_code, date), date,
      });
      const newId = insertedId(
        await tx
          .insertInto('fee_waivers')
          .values({
            organization_id: orgId,
            institute_id: instId,
            student_fee_account_id: body.student_fee_account_id,
            waiver_number: waiverNumber,
            waiver_type: body.waiver_type,
            scheme_name: body.scheme_name ?? null,
            amount: moneyString(body.amount),
            reason: body.reason,
            supporting_file_id: body.supporting_file_id ?? null,
            status: 'PENDING',
            requested_by: user.id,
          })
          .executeTakeFirstOrThrow(),
      );
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_WAIVER_REQUESTED', entityType: 'fee_waiver', entityId: newId,
        newData: { ...body, waiver_number: waiverNumber, amount: moneyString(body.amount) },
      });
      return newId;
    });
    return reply.status(201).send({ feeWaiverId: waiverId });
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId/approve', async (request) => {
    const { orgId, instId, waiverId } = waiverParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.approve');
    const body = decisionOptional.parse(request.body ?? {});
    await inTransaction(app.db, async (tx) => {
      const waiver = await tx
        .selectFrom('fee_waivers')
        .selectAll()
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', waiverId)
        .forUpdate()
        .executeTakeFirst();
      if (!waiver) throw notFound('Fee waiver');
      if (waiver.status !== 'PENDING') {
        throw new AppError(422, 'INVALID_STATUS', 'Only pending waivers can be approved', { status: waiver.status });
      }
      assertNotOwnRequest(waiver.requested_by, user.id);
      const account = await loadFeeAccount(tx, orgId, instId, Number(waiver.student_fee_account_id), true);
      if (account.account_status !== 'OPEN') throw new AppError(422, 'ACCOUNT_CLOSED', 'Cannot apply a waiver to a closed fee account');
      const amount = moneyString(waiver.amount);
      const amountCents = moneyToCents(amount);
      const allocation = await allocateToCharges(tx, {
        instId,
        accountId: Number(account.id),
        amountCents,
      });
      if (allocation.allocatedCents < amountCents) {
        throw new AppError(422, 'WAIVER_EXCEEDS_OUTSTANDING', 'Waiver amount exceeds the current unpaid charges', {
          amount,
          allocated: centsToMoney(allocation.allocatedCents),
          outstanding: centsToMoney(allocation.allocatedCents),
        });
      }
      await tx
        .insertInto('fee_waiver_allocations')
        .values(
          allocation.lines.map((line) => ({
            organization_id: orgId,
            institute_id: instId,
            fee_waiver_id: waiverId,
            student_fee_charge_id: line.chargeId,
            allocated_amount: line.amount,
          })),
        )
        .execute();
      await tx
        .updateTable('fee_waivers')
        .set({
          status: 'APPROVED',
          decided_by: user.id,
          decided_at: sql<Date>`UTC_TIMESTAMP()`,
          decision_reason: body.decision_reason ?? null,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', waiverId)
        .execute();
      await postLedger(tx, {
        orgId, instId, accountId: Number(account.id), entryType: 'WAIVER', sourceType: 'WAIVER', sourceId: waiverId,
        credit: amount, narration: `Waiver ${waiver.waiver_number}`, postedBy: user.id,
      });
      await addDueUpdate(tx, {
        orgId, instId, accountId: Number(account.id), previousDueDate: account.next_due_date, nextDueDate: account.next_due_date,
        changeSource: 'WAIVER', reason: `Waiver ${waiver.waiver_number} approved`, updatedBy: user.id,
      });
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_WAIVER_APPROVED', entityType: 'fee_waiver', entityId: waiverId,
        oldData: { status: waiver.status }, newData: { status: 'APPROVED', decision_reason: body.decision_reason ?? null, allocations: allocation.lines },
      });
    });
    return { ok: true, status: 'APPROVED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId/reject', async (request) => {
    const { orgId, instId, waiverId } = waiverParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.approve');
    const body = decisionRequired.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const waiver = await tx
        .selectFrom('fee_waivers')
        .select(['id', 'status', 'waiver_number'])
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', waiverId)
        .forUpdate()
        .executeTakeFirst();
      if (!waiver) throw notFound('Fee waiver');
      if (waiver.status !== 'PENDING') {
        throw new AppError(422, 'INVALID_STATUS', 'Only pending waivers can be rejected', { status: waiver.status });
      }
      await tx
        .updateTable('fee_waivers')
        .set({
          status: 'REJECTED',
          decided_by: user.id,
          decided_at: sql<Date>`UTC_TIMESTAMP()`,
          decision_reason: body.decision_reason,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', waiverId)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_WAIVER_REJECTED', entityType: 'fee_waiver', entityId: waiverId,
        oldData: { status: waiver.status }, newData: { status: 'REJECTED', decision_reason: body.decision_reason },
      });
    });
    return { ok: true, status: 'REJECTED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId/cancel', async (request) => {
    const { orgId, instId, waiverId } = waiverParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.manage');
    const body = cancelBody.parse(request.body ?? {});
    await inTransaction(app.db, async (tx) => {
      const waiver = await tx
        .selectFrom('fee_waivers')
        .select(['id', 'status'])
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', waiverId)
        .forUpdate()
        .executeTakeFirst();
      if (!waiver) throw notFound('Fee waiver');
      if (waiver.status !== 'PENDING') {
        throw new AppError(422, 'INVALID_STATUS', 'Only pending waivers can be cancelled', { status: waiver.status });
      }
      await tx
        .updateTable('fee_waivers')
        .set({ status: 'CANCELLED', decision_reason: body.reason ?? null })
        .where('institute_id', '=', instId)
        .where('id', '=', waiverId)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_WAIVER_CANCELLED', entityType: 'fee_waiver', entityId: waiverId,
        oldData: { status: waiver.status }, newData: { status: 'CANCELLED', reason: body.reason ?? null },
      });
    });
    return { ok: true, status: 'CANCELLED' };
  });

  // ================= Charge adjustments =================
  app.get('/orgs/:orgId/institutes/:instId/fee-adjustments', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const query = z
      .object({
        status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
        account_id: id.optional(),
        charge_id: id.optional(),
        date_from: isoDate.optional(),
        date_to: isoDate.optional(),
        limit: z.coerce.number().int().min(1).max(1000).optional(),
      })
      .parse(request.query);
    let q = app.db
      .selectFrom('student_fee_charge_adjustments as adj')
      .innerJoin('student_fee_charges as c', (j) => j.onRef('c.id', '=', 'adj.student_fee_charge_id').onRef('c.institute_id', '=', 'adj.institute_id'))
      .innerJoin('fee_heads as fh', (j) => j.onRef('fh.id', '=', 'c.fee_head_id').onRef('fh.organization_id', '=', 'c.organization_id'))
      .innerJoin('users as req', 'req.id', 'adj.requested_by')
      .leftJoin('users as dec', 'dec.id', 'adj.decided_by')
      .selectAll('adj')
      .select([
        'c.student_fee_account_id', 'c.course_year', 'c.charge_type', 'c.description as charge_description',
        'fh.head_code', 'fh.head_name', 'req.name as requested_by_name', 'dec.name as decided_by_name',
      ])
      .where('adj.organization_id', '=', orgId)
      .where('adj.institute_id', '=', instId)
      .orderBy('adj.id', 'desc')
      .limit(query.limit ?? 200);
    if (query.status) q = q.where('adj.status', '=', query.status);
    if (query.charge_id) q = q.where('adj.student_fee_charge_id', '=', query.charge_id);
    if (query.account_id) q = q.where('c.student_fee_account_id', '=', query.account_id);
    if (query.date_from) q = q.where(indianDateOf('adj.created_at'), '>=', query.date_from);
    if (query.date_to) q = q.where(indianDateOf('adj.created_at'), '<=', query.date_to);
    return { feeAdjustments: await q.execute() };
  });

  app.get('/orgs/:orgId/institutes/:instId/fee-adjustments/:adjustmentId', async (request) => {
    const { orgId, instId, adjustmentId } = adjustmentParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const row = await app.db
      .selectFrom('student_fee_charge_adjustments as adj')
      .innerJoin('student_fee_charges as c', (j) => j.onRef('c.id', '=', 'adj.student_fee_charge_id').onRef('c.institute_id', '=', 'adj.institute_id'))
      .innerJoin('fee_heads as fh', (j) => j.onRef('fh.id', '=', 'c.fee_head_id').onRef('fh.organization_id', '=', 'c.organization_id'))
      .innerJoin('users as req', 'req.id', 'adj.requested_by')
      .leftJoin('users as dec', 'dec.id', 'adj.decided_by')
      .selectAll('adj')
      .select([
        'c.student_fee_account_id', 'c.course_year', 'c.charge_type', 'c.description as charge_description',
        'fh.head_code', 'fh.head_name', 'req.name as requested_by_name', 'dec.name as decided_by_name',
      ])
      .where('adj.organization_id', '=', orgId)
      .where('adj.institute_id', '=', instId)
      .where('adj.id', '=', adjustmentId)
      .executeTakeFirst();
    if (!row) throw notFound('Fee adjustment');
    return { feeAdjustment: row };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-adjustments', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = adjustmentRequestBody.parse(request.body);
    const adjustmentId = await inTransaction(app.db, async (tx) => {
      const charge = await tx
        .selectFrom('student_fee_charges')
        .selectAll()
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', body.student_fee_charge_id)
        .executeTakeFirst();
      if (!charge) throw new AppError(422, 'UNKNOWN_CHARGE', 'Charge not found in this institute');
      await loadFeeAccount(tx, orgId, instId, Number(charge.student_fee_account_id));
      const inst = await getInstitute(tx, orgId, instId);
      const date = indianDate();
      const adjustmentNumber = await nextDocumentNumber(tx, {
        orgId, instId, docType: 'ADJUSTMENT', prefix: docPrefix('ADJ', inst.mis_code, date), date,
      });
      const newId = insertedId(
        await tx
          .insertInto('student_fee_charge_adjustments')
          .values({
            organization_id: orgId,
            institute_id: instId,
            student_fee_charge_id: body.student_fee_charge_id,
            adjustment_number: adjustmentNumber,
            adjustment_type: body.adjustment_type,
            amount: moneyString(body.amount),
            reason: body.reason,
            status: 'PENDING',
            requested_by: user.id,
          })
          .executeTakeFirstOrThrow(),
      );
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_ADJUSTMENT_REQUESTED', entityType: 'student_fee_charge_adjustment', entityId: newId,
        newData: { ...body, adjustment_number: adjustmentNumber, amount: moneyString(body.amount) },
      });
      return newId;
    });
    return reply.status(201).send({ feeAdjustmentId: adjustmentId });
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-adjustments/:adjustmentId/approve', async (request) => {
    const { orgId, instId, adjustmentId } = adjustmentParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.approve');
    const body = decisionOptional.parse(request.body ?? {});
    await inTransaction(app.db, async (tx) => {
      const adj = await tx
        .selectFrom('student_fee_charge_adjustments')
        .selectAll()
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', adjustmentId)
        .forUpdate()
        .executeTakeFirst();
      if (!adj) throw notFound('Fee adjustment');
      if (adj.status !== 'PENDING') {
        throw new AppError(422, 'INVALID_STATUS', 'Only pending adjustments can be approved', { status: adj.status });
      }
      assertNotOwnRequest(adj.requested_by, user.id);
      const charge = await tx
        .selectFrom('student_fee_charges')
        .select(['id', 'student_fee_account_id', 'course_year', 'charge_type'])
        .where('institute_id', '=', instId)
        .where('id', '=', Number(adj.student_fee_charge_id))
        .executeTakeFirstOrThrow();
      const account = await loadFeeAccount(tx, orgId, instId, Number(charge.student_fee_account_id), true);
      if (account.account_status !== 'OPEN') throw new AppError(422, 'ACCOUNT_CLOSED', 'Cannot adjust a charge on a closed fee account');
      const amount = moneyString(adj.amount);
      const amountCents = moneyToCents(amount);
      const balances = await chargeBalances(tx, instId, Number(account.id), true);
      const balance = balances.find((b) => b.chargeId === Number(charge.id));
      if (!balance) throw notFound('Charge');
      if (adj.adjustment_type === 'CREDIT' && amountCents > balance.outstandingCents) {
        throw new AppError(422, 'OVER_ADJUSTMENT', 'Credit adjustment exceeds the charge outstanding', {
          charge_id: Number(charge.id),
          outstanding: centsToMoney(balance.outstandingCents),
          requested: amount,
        });
      }
      if (adj.adjustment_type === 'DEBIT' && charge.charge_type !== 'LATE_FINE') {
        await assertChargeWithinCap(tx, { orgId, instId, accountId: Number(account.id), courseYear: Number(charge.course_year), addCents: amountCents });
      }
      await tx
        .updateTable('student_fee_charge_adjustments')
        .set({
          status: 'APPROVED',
          decided_by: user.id,
          decided_at: sql<Date>`UTC_TIMESTAMP()`,
          decision_reason: body.decision_reason ?? null,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', adjustmentId)
        .execute();
      const isDebit = adj.adjustment_type === 'DEBIT';
      await postLedger(tx, {
        orgId, instId, accountId: Number(account.id), entryType: 'ADJUSTMENT', sourceType: 'ADJUSTMENT', sourceId: adjustmentId,
        ...(isDebit ? { debit: amount } : { credit: amount }),
        narration: `Charge adjustment ${adj.adjustment_number} (${adj.adjustment_type})`,
        postedBy: user.id,
      });
      if (isDebit) await applyAdvance(tx, { orgId, instId, accountId: Number(account.id) });
      await addDueUpdate(tx, {
        orgId, instId, accountId: Number(account.id), previousDueDate: account.next_due_date, nextDueDate: account.next_due_date,
        changeSource: 'ADJUSTMENT', reason: `Adjustment ${adj.adjustment_number} approved`, updatedBy: user.id,
      });
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_ADJUSTMENT_APPROVED', entityType: 'student_fee_charge_adjustment', entityId: adjustmentId,
        oldData: { status: adj.status }, newData: { status: 'APPROVED', decision_reason: body.decision_reason ?? null },
      });
    });
    return { ok: true, status: 'APPROVED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-adjustments/:adjustmentId/reject', async (request) => {
    const { orgId, instId, adjustmentId } = adjustmentParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.approve');
    const body = decisionRequired.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const adj = await tx
        .selectFrom('student_fee_charge_adjustments')
        .select(['id', 'status'])
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', adjustmentId)
        .forUpdate()
        .executeTakeFirst();
      if (!adj) throw notFound('Fee adjustment');
      if (adj.status !== 'PENDING') {
        throw new AppError(422, 'INVALID_STATUS', 'Only pending adjustments can be rejected', { status: adj.status });
      }
      await tx
        .updateTable('student_fee_charge_adjustments')
        .set({
          status: 'REJECTED',
          decided_by: user.id,
          decided_at: sql<Date>`UTC_TIMESTAMP()`,
          decision_reason: body.decision_reason,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', adjustmentId)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_ADJUSTMENT_REJECTED', entityType: 'student_fee_charge_adjustment', entityId: adjustmentId,
        oldData: { status: adj.status }, newData: { status: 'REJECTED', decision_reason: body.decision_reason },
      });
    });
    return { ok: true, status: 'REJECTED' };
  });

  // ================= Refunds =================
  app.get('/orgs/:orgId/institutes/:instId/fee-refunds', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const query = z
      .object({
        status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'PAID', 'CANCELLED']).optional(),
        account_id: id.optional(),
        student_id: id.optional(),
        refund_method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']).optional(),
        date_from: isoDate.optional(),
        date_to: isoDate.optional(),
        q: z.string().trim().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(1000).optional(),
      })
      .parse(request.query);
    let q = app.db
      .selectFrom('fee_refunds as r')
      .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'r.student_fee_account_id').onRef('a.institute_id', '=', 'r.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'r.organization_id'))
      .innerJoin('users as req', 'req.id', 'r.requested_by')
      .leftJoin('users as dec', 'dec.id', 'r.decided_by')
      .leftJoin('users as paid', 'paid.id', 'r.paid_by')
      .selectAll('r')
      .select([
        'a.enrollment_id', 'e.student_id', 's.student_code', 's.full_name as student_name',
        'req.name as requested_by_name', 'dec.name as decided_by_name', 'paid.name as paid_by_name',
      ])
      .where('r.organization_id', '=', orgId)
      .where('r.institute_id', '=', instId)
      .orderBy('r.id', 'desc')
      .limit(query.limit ?? 200);
    if (query.status) q = q.where('r.status', '=', query.status);
    if (query.account_id) q = q.where('r.student_fee_account_id', '=', query.account_id);
    if (query.student_id) q = q.where('e.student_id', '=', query.student_id);
    if (query.refund_method) q = q.where('r.refund_method', '=', query.refund_method);
    if (query.date_from) q = q.where(indianDateOf('r.created_at'), '>=', query.date_from);
    if (query.date_to) q = q.where(indianDateOf('r.created_at'), '<=', query.date_to);
    if (query.q) {
      const term = `%${query.q.replace(/[%_]/g, '\\$&')}%`;
      q = q.where((eb) => eb.or([
        eb('r.refund_number', 'like', term),
        eb('r.reference_number', 'like', term),
        eb('s.full_name', 'like', term),
        eb('s.student_code', 'like', term),
      ]));
    }
    return { feeRefunds: await q.execute() };
  });

  app.get('/orgs/:orgId/institutes/:instId/fee-refunds/:refundId', async (request) => {
    const { orgId, instId, refundId } = refundParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const refund = await app.db
      .selectFrom('fee_refunds as r')
      .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'r.student_fee_account_id').onRef('a.institute_id', '=', 'r.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'r.organization_id'))
      .innerJoin('users as req', 'req.id', 'r.requested_by')
      .leftJoin('users as dec', 'dec.id', 'r.decided_by')
      .leftJoin('users as paid', 'paid.id', 'r.paid_by')
      .selectAll('r')
      .select([
        'a.enrollment_id', 'e.student_id', 's.student_code', 's.full_name as student_name',
        'req.name as requested_by_name', 'dec.name as decided_by_name', 'paid.name as paid_by_name',
      ])
      .where('r.organization_id', '=', orgId)
      .where('r.institute_id', '=', instId)
      .where('r.id', '=', refundId)
      .executeTakeFirst();
    if (!refund) throw notFound('Fee refund');
    const allocations = await app.db
      .selectFrom('fee_refund_allocations as ra')
      .innerJoin('student_fee_charges as c', (j) => j.onRef('c.id', '=', 'ra.student_fee_charge_id').onRef('c.institute_id', '=', 'ra.institute_id'))
      .innerJoin('fee_heads as fh', (j) => j.onRef('fh.id', '=', 'c.fee_head_id').onRef('fh.organization_id', '=', 'c.organization_id'))
      .select([
        'ra.id', 'ra.student_fee_charge_id', 'ra.allocated_amount',
        'c.course_year', 'c.description', 'fh.head_code', 'fh.head_name',
      ])
      .where('ra.organization_id', '=', orgId)
      .where('ra.institute_id', '=', instId)
      .where('ra.fee_refund_id', '=', refundId)
      .orderBy('ra.id')
      .execute();
    return { feeRefund: { ...refund, allocations } };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-refunds', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = refundRequestBody.parse(request.body);
    const refundId = await inTransaction(app.db, async (tx) => {
      const account = await loadFeeAccount(tx, orgId, instId, body.student_fee_account_id, true);
      // A closed account can still hold the trainee's money, so its credit stays refundable.
      const amountCents = moneyToCents(body.amount);
      const creditCents = await accountCreditCents(tx, instId, Number(account.id));
      if (amountCents > creditCents) {
        throw new AppError(422, 'REFUND_EXCEEDS_CREDIT', 'Refund amount exceeds the verified credit balance of the fee account', {
          amount: moneyString(body.amount),
          available_credit: centsToMoney(Math.max(0, creditCents)),
        });
      }
      const inst = await getInstitute(tx, orgId, instId);
      const date = indianDate();
      const refundNumber = await nextDocumentNumber(tx, {
        orgId, instId, docType: 'REFUND', prefix: docPrefix('RFD', inst.mis_code, date), date,
      });
      const newId = insertedId(
        await tx
          .insertInto('fee_refunds')
          .values({
            organization_id: orgId,
            institute_id: instId,
            student_fee_account_id: body.student_fee_account_id,
            refund_number: refundNumber,
            amount: moneyString(body.amount),
            refund_method: body.refund_method,
            reference_number: body.reference_number ?? null,
            reason: body.reason,
            status: 'PENDING',
            requested_by: user.id,
          })
          .executeTakeFirstOrThrow(),
      );
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_REFUND_REQUESTED', entityType: 'fee_refund', entityId: newId,
        newData: { ...body, refund_number: refundNumber, amount: moneyString(body.amount) },
      });
      return newId;
    });
    return reply.status(201).send({ feeRefundId: refundId });
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/approve', async (request) => {
    const { orgId, instId, refundId } = refundParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.approve');
    const body = decisionOptional.parse(request.body ?? {});
    await inTransaction(app.db, async (tx) => {
      const refund = await tx
        .selectFrom('fee_refunds')
        .selectAll()
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', refundId)
        .forUpdate()
        .executeTakeFirst();
      if (!refund) throw notFound('Fee refund');
      if (refund.status !== 'PENDING') {
        throw new AppError(422, 'INVALID_STATUS', 'Only pending refunds can be approved', { status: refund.status });
      }
      assertNotOwnRequest(refund.requested_by, user.id);
      const account = await loadFeeAccount(tx, orgId, instId, Number(refund.student_fee_account_id), true);
      const creditCents = await accountCreditCents(tx, instId, Number(account.id));
      const amountCents = moneyToCents(moneyString(refund.amount));
      if (amountCents > creditCents) {
        throw new AppError(422, 'REFUND_EXCEEDS_CREDIT', 'Refund amount exceeds the verified credit balance of the fee account', {
          amount: moneyString(refund.amount),
          available_credit: centsToMoney(Math.max(0, creditCents)),
        });
      }
      await tx
        .updateTable('fee_refunds')
        .set({
          status: 'APPROVED',
          decided_by: user.id,
          decided_at: sql<Date>`UTC_TIMESTAMP()`,
          decision_reason: body.decision_reason ?? null,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', refundId)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_REFUND_APPROVED', entityType: 'fee_refund', entityId: refundId,
        oldData: { status: refund.status }, newData: { status: 'APPROVED', decision_reason: body.decision_reason ?? null },
      });
    });
    return { ok: true, status: 'APPROVED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/reject', async (request) => {
    const { orgId, instId, refundId } = refundParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.approve');
    const body = decisionRequired.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const refund = await tx
        .selectFrom('fee_refunds')
        .select(['id', 'status'])
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', refundId)
        .forUpdate()
        .executeTakeFirst();
      if (!refund) throw notFound('Fee refund');
      if (refund.status !== 'PENDING') {
        throw new AppError(422, 'INVALID_STATUS', 'Only pending refunds can be rejected', { status: refund.status });
      }
      await tx
        .updateTable('fee_refunds')
        .set({
          status: 'REJECTED',
          decided_by: user.id,
          decided_at: sql<Date>`UTC_TIMESTAMP()`,
          decision_reason: body.decision_reason,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', refundId)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_REFUND_REJECTED', entityType: 'fee_refund', entityId: refundId,
        oldData: { status: refund.status }, newData: { status: 'REJECTED', decision_reason: body.decision_reason },
      });
    });
    return { ok: true, status: 'REJECTED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/cancel', async (request) => {
    const { orgId, instId, refundId } = refundParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = cancelBody.parse(request.body ?? {});
    await inTransaction(app.db, async (tx) => {
      const refund = await tx
        .selectFrom('fee_refunds')
        .select(['id', 'status'])
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', refundId)
        .forUpdate()
        .executeTakeFirst();
      if (!refund) throw notFound('Fee refund');
      if (!['PENDING', 'APPROVED'].includes(refund.status)) {
        throw new AppError(422, 'INVALID_STATUS', 'Only pending or approved refunds can be cancelled', { status: refund.status });
      }
      const reason = body.reason ?? 'Cancelled';
      await tx
        .updateTable('fee_refunds')
        .set({
          status: 'CANCELLED',
          cancelled_by: user.id,
          cancelled_at: sql<Date>`UTC_TIMESTAMP()`,
          cancelled_reason: reason,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', refundId)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_REFUND_CANCELLED', entityType: 'fee_refund', entityId: refundId,
        oldData: { status: refund.status }, newData: { status: 'CANCELLED', cancelled_reason: reason },
      });
    });
    return { ok: true, status: 'CANCELLED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/pay', async (request) => {
    const { orgId, instId, refundId } = refundParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = refundPayBody.parse(request.body ?? {});
    const result = await inTransaction(app.db, async (tx) => {
      const refund = await tx
        .selectFrom('fee_refunds')
        .selectAll()
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', refundId)
        .forUpdate()
        .executeTakeFirst();
      if (!refund) throw notFound('Fee refund');
      if (refund.status !== 'APPROVED') {
        throw new AppError(422, 'INVALID_STATUS', 'Only approved refunds can be marked paid', { status: refund.status });
      }
      assertNotAlone(refund, user.id);
      const account = await loadFeeAccount(tx, orgId, instId, Number(refund.student_fee_account_id), true);
      const amount = moneyString(refund.amount);
      const amountCents = moneyToCents(amount);
      const creditCents = await accountCreditCents(tx, instId, Number(account.id));
      if (amountCents > creditCents) {
        throw new AppError(422, 'REFUND_EXCEEDS_CREDIT', 'Refund amount exceeds the verified credit balance of the fee account', {
          amount,
          available_credit: centsToMoney(Math.max(0, creditCents)),
        });
      }
      const isCash = refund.refund_method === 'CASH';
      let drawerId: number | null = null;
      if (isCash) {
        const drawer = await findOpenDrawer(tx, instId, user.id, true);
        if (!drawer) throw new AppError(422, 'CASH_DRAWER_REQUIRED', 'Open your cash drawer before paying a cash refund', { constraint: 'chk_rf_cash' });
        const held = await drawerExpectedCents(tx, drawer);
        if (amountCents > held) {
          throw new AppError(422, 'INSUFFICIENT_DRAWER_CASH', 'Cash refund cannot exceed the cash held in the drawer', {
            available: centsToMoney(held), requested: amount,
          });
        }
        drawerId = Number(drawer.id);
      }
      const reference = (body.reference_number ?? refund.reference_number ?? '').trim() || null;
      if (!isCash && !reference) {
        throw new AppError(422, 'REFUND_REFERENCE_REQUIRED', 'Non-cash refunds need a reference number', { constraint: 'chk_rf_ref' });
      }
      const lines = body.allocations ?? [];
      const seen = new Set<number>();
      let allocatedCents = 0;
      for (const line of lines) {
        if (seen.has(line.charge_id)) throw new AppError(422, 'DUPLICATE_CHARGE_ALLOCATION', 'A charge is listed twice in allocations');
        seen.add(line.charge_id);
        allocatedCents += moneyToCents(line.amount);
      }
      if (allocatedCents > amountCents) {
        throw new AppError(422, 'OVER_ALLOCATION', 'Refund allocations cannot exceed the refund amount');
      }
      if (lines.length > 0) {
        const chargeRows = await tx
          .selectFrom('student_fee_charges')
          .select('id')
          .where('institute_id', '=', instId)
          .where('student_fee_account_id', '=', Number(refund.student_fee_account_id))
          .where('id', 'in', lines.map((l) => l.charge_id))
          .execute();
        if (chargeRows.length !== lines.length) {
          throw new AppError(422, 'UNKNOWN_CHARGE', 'A refund allocation references a charge outside this fee account');
        }
        await tx
          .insertInto('fee_refund_allocations')
          .values(
            lines.map((line) => ({
              organization_id: orgId,
              institute_id: instId,
              fee_refund_id: refundId,
              student_fee_charge_id: line.charge_id,
              allocated_amount: moneyString(line.amount),
            })),
          )
          .execute();
      }
      await postLedger(tx, {
        orgId, instId, accountId: Number(account.id), entryType: 'REFUND', sourceType: 'REFUND', sourceId: refundId,
        debit: amount, narration: `Refund ${refund.refund_number} (${refund.refund_method})`, postedBy: user.id,
      });
      if (isCash) {
        await insertDrawerMovement(tx, {
          orgId, instId, sessionId: drawerId!, movementType: 'REFUND_OUT', sourceType: 'REFUND', sourceId: refundId,
          amount, reason: `Cash refund ${refund.refund_number}`, createdBy: user.id,
        });
      }
      await tx
        .updateTable('fee_refunds')
        .set({
          status: 'PAID',
          reference_number: reference,
          paid_by: user.id,
          refunded_at: sql<Date>`UTC_TIMESTAMP()`,
          cash_drawer_session_id: drawerId,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', refundId)
        .execute();
      await addDueUpdate(tx, {
        orgId, instId, accountId: Number(account.id), previousDueDate: account.next_due_date, nextDueDate: account.next_due_date,
        changeSource: 'SETTLEMENT', reason: `Refund ${refund.refund_number} paid`, updatedBy: user.id,
      });
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_REFUND_PAID', entityType: 'fee_refund', entityId: refundId,
        oldData: { status: refund.status }, newData: {
          status: 'PAID', amount, refund_method: refund.refund_method, reference_number: reference,
          cash_drawer_session_id: drawerId, allocations: lines,
        },
      });
      return { status: 'PAID', cashDrawerSessionId: drawerId, referenceNumber: reference };
    });
    return { ok: true, feeRefundId: refundId, ...result };
  });

  // ================= Payment reversals =================
  app.get('/orgs/:orgId/institutes/:instId/fee-payment-reversals', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const query = z
      .object({
        status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'EXECUTED', 'CANCELLED']).optional(),
        payment_id: id.optional(),
        date_from: isoDate.optional(),
        date_to: isoDate.optional(),
        limit: z.coerce.number().int().min(1).max(1000).optional(),
      })
      .parse(request.query);
    let q = app.db
      .selectFrom('fee_payment_reversals as rv')
      .innerJoin('fee_payments as p', (j) => j.onRef('p.id', '=', 'rv.original_payment_id').onRef('p.institute_id', '=', 'rv.institute_id'))
      .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'p.student_fee_account_id').onRef('a.institute_id', '=', 'p.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'p.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'p.organization_id'))
      .innerJoin('users as req', 'req.id', 'rv.requested_by')
      .leftJoin('users as dec', 'dec.id', 'rv.decided_by')
      .leftJoin('users as exe', 'exe.id', 'rv.executed_by')
      .selectAll('rv')
      .select([
        'p.payment_number', 'p.amount as payment_amount', 'p.payment_method', 'p.reference_number',
        'p.payment_date', 'p.status as payment_status', 'p.student_fee_account_id',
        's.student_code', 's.full_name as student_name',
        'req.name as requested_by_name', 'dec.name as decided_by_name', 'exe.name as executed_by_name',
      ])
      .where('rv.organization_id', '=', orgId)
      .where('rv.institute_id', '=', instId)
      .orderBy('rv.id', 'desc')
      .limit(query.limit ?? 200);
    if (query.status) q = q.where('rv.status', '=', query.status);
    if (query.payment_id) q = q.where('rv.original_payment_id', '=', query.payment_id);
    if (query.date_from) q = q.where(indianDateOf('rv.created_at'), '>=', query.date_from);
    if (query.date_to) q = q.where(indianDateOf('rv.created_at'), '<=', query.date_to);
    return { feePaymentReversals: await q.execute() };
  });

  app.get('/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId', async (request) => {
    const { orgId, instId, reversalId } = reversalParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const reversal = await app.db
      .selectFrom('fee_payment_reversals as rv')
      .innerJoin('fee_payments as p', (j) => j.onRef('p.id', '=', 'rv.original_payment_id').onRef('p.institute_id', '=', 'rv.institute_id'))
      .innerJoin('users as req', 'req.id', 'rv.requested_by')
      .leftJoin('users as dec', 'dec.id', 'rv.decided_by')
      .leftJoin('users as exe', 'exe.id', 'rv.executed_by')
      .selectAll('rv')
      .select([
        'p.payment_number', 'p.amount as payment_amount', 'p.payment_method', 'p.reference_number',
        'p.payment_date', 'p.status as payment_status', 'p.student_fee_account_id',
        'req.name as requested_by_name', 'dec.name as decided_by_name', 'exe.name as executed_by_name',
      ])
      .where('rv.organization_id', '=', orgId)
      .where('rv.institute_id', '=', instId)
      .where('rv.id', '=', reversalId)
      .executeTakeFirst();
    if (!reversal) throw notFound('Payment reversal');
    const receipt = await app.db
      .selectFrom('fee_receipts')
      .selectAll()
      .where('institute_id', '=', instId)
      .where('fee_payment_id', '=', reversal.original_payment_id)
      .executeTakeFirst();
    return { feePaymentReversal: reversal, receipt: receipt ?? null };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-payment-reversals', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = reversalRequestBody.parse(request.body);
    let reversalId: number;
    try {
      reversalId = await inTransaction(app.db, async (tx) => {
        const payment = await tx
          .selectFrom('fee_payments')
          .selectAll()
          .where('organization_id', '=', orgId)
          .where('institute_id', '=', instId)
          .where('id', '=', body.original_payment_id)
          .forUpdate()
          .executeTakeFirst();
        if (!payment) throw notFound('Payment');
        if (payment.status !== 'POSTED') {
          throw new AppError(422, 'PAYMENT_NOT_POSTED', 'Only a posted payment can be reversed', { status: payment.status });
        }
        await assertCashStillHeld(tx, instId, payment);
        const inst = await getInstitute(tx, orgId, instId);
        const date = indianDate();
        const reversalNumber = await nextDocumentNumber(tx, {
          orgId, instId, docType: 'REVERSAL', prefix: docPrefix('REV', inst.mis_code, date), date,
        });
        const newId = insertedId(
          await tx
            .insertInto('fee_payment_reversals')
            .values({
              organization_id: orgId,
              institute_id: instId,
              original_payment_id: body.original_payment_id,
              reversal_number: reversalNumber,
              reason: body.reason,
              status: 'PENDING',
              requested_by: user.id,
            })
            .executeTakeFirstOrThrow(),
        );
        await audit(tx, request, {
          organizationId: orgId, instituteId: instId, action: 'FEE_PAYMENT_REVERSAL_REQUESTED', entityType: 'fee_payment_reversal', entityId: newId,
          newData: { original_payment_id: body.original_payment_id, reversal_number: reversalNumber, reason: body.reason },
        });
        return newId;
      });
    } catch (error) {
      if (isDuplicateKey(error) && duplicateKeyName(error) === 'uq_reversal_open') {
        throw new AppError(409, 'OPEN_REVERSAL_EXISTS', 'This payment already has an open reversal request', { key: 'uq_reversal_open' });
      }
      throw error;
    }
    return reply.status(201).send({ feePaymentReversalId: reversalId });
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/approve', async (request) => {
    const { orgId, instId, reversalId } = reversalParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.approve');
    const body = decisionOptional.parse(request.body ?? {});
    await inTransaction(app.db, async (tx) => {
      const reversal = await tx
        .selectFrom('fee_payment_reversals')
        .select(['id', 'status', 'requested_by'])
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', reversalId)
        .forUpdate()
        .executeTakeFirst();
      if (!reversal) throw notFound('Payment reversal');
      if (reversal.status !== 'PENDING') {
        throw new AppError(422, 'INVALID_STATUS', 'Only pending reversals can be approved', { status: reversal.status });
      }
      assertNotOwnRequest(reversal.requested_by, user.id);
      await tx
        .updateTable('fee_payment_reversals')
        .set({
          status: 'APPROVED',
          decided_by: user.id,
          decided_at: sql<Date>`UTC_TIMESTAMP()`,
          decision_reason: body.decision_reason ?? null,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', reversalId)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_PAYMENT_REVERSAL_APPROVED', entityType: 'fee_payment_reversal', entityId: reversalId,
        oldData: { status: reversal.status }, newData: { status: 'APPROVED', decision_reason: body.decision_reason ?? null },
      });
    });
    return { ok: true, status: 'APPROVED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/reject', async (request) => {
    const { orgId, instId, reversalId } = reversalParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.approve');
    const body = decisionRequired.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const reversal = await tx
        .selectFrom('fee_payment_reversals')
        .select(['id', 'status'])
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', reversalId)
        .forUpdate()
        .executeTakeFirst();
      if (!reversal) throw notFound('Payment reversal');
      if (reversal.status !== 'PENDING') {
        throw new AppError(422, 'INVALID_STATUS', 'Only pending reversals can be rejected', { status: reversal.status });
      }
      await tx
        .updateTable('fee_payment_reversals')
        .set({
          status: 'REJECTED',
          decided_by: user.id,
          decided_at: sql<Date>`UTC_TIMESTAMP()`,
          decision_reason: body.decision_reason,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', reversalId)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_PAYMENT_REVERSAL_REJECTED', entityType: 'fee_payment_reversal', entityId: reversalId,
        oldData: { status: reversal.status }, newData: { status: 'REJECTED', decision_reason: body.decision_reason },
      });
    });
    return { ok: true, status: 'REJECTED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/cancel', async (request) => {
    const { orgId, instId, reversalId } = reversalParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = cancelBody.parse(request.body ?? {});
    await inTransaction(app.db, async (tx) => {
      const reversal = await tx
        .selectFrom('fee_payment_reversals')
        .select(['id', 'status'])
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', reversalId)
        .forUpdate()
        .executeTakeFirst();
      if (!reversal) throw notFound('Payment reversal');
      if (!['PENDING', 'APPROVED'].includes(reversal.status)) {
        throw new AppError(422, 'INVALID_STATUS', 'Only pending or approved reversals can be cancelled', { status: reversal.status });
      }
      const reason = body.reason ?? 'Cancelled';
      await tx
        .updateTable('fee_payment_reversals')
        .set({
          status: 'CANCELLED',
          cancelled_by: user.id,
          cancelled_at: sql<Date>`UTC_TIMESTAMP()`,
          cancelled_reason: reason,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', reversalId)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_PAYMENT_REVERSAL_CANCELLED', entityType: 'fee_payment_reversal', entityId: reversalId,
        oldData: { status: reversal.status }, newData: { status: 'CANCELLED', cancelled_reason: reason },
      });
    });
    return { ok: true, status: 'CANCELLED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/execute', async (request) => {
    const { orgId, instId, reversalId } = reversalParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const result = await inTransaction(app.db, async (tx) => {
      const reversal = await tx
        .selectFrom('fee_payment_reversals')
        .selectAll()
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', reversalId)
        .forUpdate()
        .executeTakeFirst();
      if (!reversal) throw notFound('Payment reversal');
      if (reversal.status !== 'APPROVED') {
        throw new AppError(422, 'INVALID_STATUS', 'Only approved reversals can be executed', { status: reversal.status });
      }
      if (reversal.decided_by === null || reversal.decided_at === null) {
        throw new AppError(422, 'APPROVAL_REQUIRED', 'Reversal approval record is missing', { constraint: 'chk_rv_exec' });
      }
      assertNotAlone(reversal, user.id);
      const payment = await tx
        .selectFrom('fee_payments')
        .selectAll()
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', Number(reversal.original_payment_id))
        .forUpdate()
        .executeTakeFirst();
      if (!payment) throw notFound('Payment');
      if (payment.status !== 'POSTED') {
        throw new AppError(422, 'PAYMENT_NOT_POSTED', 'The original payment is no longer posted', { status: payment.status });
      }
      const account = await loadFeeAccount(tx, orgId, instId, Number(payment.student_fee_account_id), true);
      await assertCashStillHeld(tx, instId, payment);
      const amount = moneyString(payment.amount);
      const amountCents = moneyToCents(amount);
      await postLedger(tx, {
        orgId, instId, accountId: Number(account.id), entryType: 'REVERSAL', sourceType: 'REVERSAL', sourceId: reversalId,
        debit: amount, narration: `Reversal ${reversal.reversal_number}: ${reversal.reason}`.slice(0, 255), postedBy: user.id,
      });
      await tx
        .updateTable('fee_payments')
        .set({ status: 'REVERSED' })
        .where('institute_id', '=', instId)
        .where('id', '=', Number(payment.id))
        .execute();
      // Money left over from other payments now pays the charges this one had paid.
      await applyAdvance(tx, { orgId, instId, accountId: Number(account.id) });
      const receipt = await tx
        .selectFrom('fee_receipts')
        .select(['id', 'receipt_number', 'status'])
        .where('institute_id', '=', instId)
        .where('fee_payment_id', '=', Number(payment.id))
        .executeTakeFirst();
      if (receipt && receipt.status === 'ISSUED') {
        await tx
          .updateTable('fee_receipts')
          .set({
            status: 'VOID',
            voided_by: user.id,
            voided_at: sql<Date>`UTC_TIMESTAMP()`,
            void_reason: `Reversal ${reversal.reversal_number}: ${reversal.reason}`.slice(0, 500),
          })
          .where('institute_id', '=', instId)
          .where('id', '=', receipt.id)
          .execute();
      }
      let drawerId: number | null = null;
      if (payment.payment_method === 'CASH') {
        const drawer = await findOpenDrawer(tx, instId, user.id, true);
        if (!drawer) {
          throw new AppError(422, 'CASH_DRAWER_REQUIRED', 'Open your cash drawer to reverse a cash payment', { constraint: 'chk_rev_cash' });
        }
        const held = await drawerExpectedCents(tx, drawer);
        if (amountCents > held) {
          throw new AppError(422, 'INSUFFICIENT_DRAWER_CASH', 'Cash reversal cannot exceed the cash held in the drawer', {
            available: centsToMoney(held), requested: amount,
          });
        }
        await insertDrawerMovement(tx, {
          orgId, instId, sessionId: Number(drawer.id), movementType: 'REVERSAL_OUT', sourceType: 'REVERSAL', sourceId: reversalId,
          amount, reason: `Cash reversal ${reversal.reversal_number}`, createdBy: user.id,
        });
        drawerId = Number(drawer.id);
      }
      await tx
        .updateTable('fee_payment_reversals')
        .set({
          status: 'EXECUTED',
          executed_by: user.id,
          executed_at: sql<Date>`UTC_TIMESTAMP()`,
          cash_drawer_session_id: drawerId,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', reversalId)
        .execute();
      await addDueUpdate(tx, {
        orgId, instId, accountId: Number(account.id), paymentId: Number(payment.id),
        previousDueDate: account.next_due_date, nextDueDate: account.next_due_date,
        changeSource: 'REVERSAL', reason: `Payment ${payment.payment_number} reversed`, updatedBy: user.id,
      });
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_PAYMENT_REVERSAL_EXECUTED', entityType: 'fee_payment_reversal', entityId: reversalId,
        oldData: { status: reversal.status, payment_status: payment.status }, newData: {
          status: 'EXECUTED', payment_status: 'REVERSED', receipt_status: receipt ? 'VOID' : null,
          amount, cash_drawer_session_id: drawerId,
        },
      });
      return {
        status: 'EXECUTED', paymentId: Number(payment.id), paymentStatus: 'REVERSED',
        receiptId: receipt ? Number(receipt.id) : null, receiptStatus: receipt ? 'VOID' : null,
        cashDrawerSessionId: drawerId,
      };
    });
    return { ok: true, feePaymentReversalId: reversalId, ...result };
  });
}
