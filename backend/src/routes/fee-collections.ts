import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import type { Config } from '../config.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { indianDate, indianDateOf } from '../dates.js';
import { AppError, notFound } from '../errors.js';
import {
  allocateToCharges,
  centsToMoney,
  moneyToCents,
  postLedger,
} from '../services/fees.js';
import { signedFileUrl } from '../services/files.js';
import { docPrefix, nextDocumentNumber } from '../services/sequences.js';
import {
  amountNumber,
  drawerExpectedCents,
  duplicateKeyName,
  findOpenDrawer,
  getInstitute,
  insertDrawerMovement,
  isoDateTime,
  isDuplicateKey,
  loadFeeAccount,
  moneyString,
  positiveAmount,
  requestFingerprint,
  toDateTime,
} from './fees-shared.js';
import { accountCreditCents } from './fee-approvals.js';
import { id, instParams, isoDate } from './params.js';

export const cashDrawerOpenBody = z.object({
  opening_balance: amountNumber.optional(),
});
export const cashDrawerMovementBody = z.object({
  movement_type: z.enum(['ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'BANK_DEPOSIT_OUT']),
  amount: positiveAmount,
  reason: z.string().trim().min(2).max(255),
});
export const cashDrawerCloseBody = z.object({
  actual_closing_balance: amountNumber,
  closing_note: z.string().trim().min(2).max(1000).optional(),
});
export const paymentBody = z.object({
  student_fee_account_id: id,
  amount: positiveAmount,
  payment_method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'DD', 'OTHER']),
  reference_number: z.string().trim().min(1).max(100).nullish(),
  payer_name: z.string().trim().min(1).max(150).nullish(),
  payment_date: isoDateTime.optional(),
  idempotency_key: z.string().trim().min(1).max(100).optional(),
  receipt_book_number: z.string().trim().min(1).max(60).nullish(),
  allocations: z
    .array(z.object({ charge_id: id, amount: positiveAmount }))
    .max(100)
    .optional(),
});

const drawerParams = z.object({ orgId: id, instId: id, drawerId: id });
const paymentParams = z.object({ orgId: id, instId: id, paymentId: id });
const receiptParams = z.object({ orgId: id, instId: id, receiptId: id });

function drawerSummary(row: {
  opening_balance: string;
  expected_closing_balance: string | null;
  actual_closing_balance: string | null;
  difference_amount: string | null;
}, movements: { movement_type: string; amount: string }[], storedExpected: string | null) {
  let cashIn = 0;
  let cashOut = 0;
  for (const m of movements) {
    const cents = moneyToCents(m.amount);
    if (m.movement_type === 'PAYMENT_IN' || m.movement_type === 'ADJUSTMENT_IN') cashIn += cents;
    else cashOut += cents;
  }
  const expectedCents = moneyToCents(storedExpected ?? centsToMoney(moneyToCents(row.opening_balance) + cashIn - cashOut));
  return {
    opening_balance: moneyString(row.opening_balance),
    cash_in: centsToMoney(cashIn),
    cash_out: centsToMoney(cashOut),
    expected_closing_balance: centsToMoney(moneyToCents(storedExpected ?? row.expected_closing_balance ?? centsToMoney(expectedCents))),
    actual_closing_balance: row.actual_closing_balance === null ? null : moneyString(row.actual_closing_balance),
    difference_amount: row.difference_amount === null ? null : moneyString(row.difference_amount),
  };
}

type PaymentDetailDb = Database | Tx;

async function loadPaymentDetail(db: PaymentDetailDb, instId: number, paymentId: number) {
  const payment = await db
    .selectFrom('fee_payments as p')
    .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'p.student_fee_account_id').onRef('a.institute_id', '=', 'p.institute_id'))
    .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
    .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'p.organization_id'))
    .innerJoin('users as u', 'u.id', 'p.collected_by')
    .selectAll('p')
    .select([
      's.student_code', 's.full_name as student_name', 's.mobile as student_mobile',
      'a.enrollment_id', 'e.current_course_year', 'e.status as enrollment_status',
      'u.name as collected_by_name',
    ])
    .where('p.institute_id', '=', instId)
    .where('p.id', '=', paymentId)
    .executeTakeFirst();
  if (!payment) throw notFound('Payment');
  const receipt = await db
    .selectFrom('fee_receipts')
    .selectAll()
    .where('institute_id', '=', instId)
    .where('fee_payment_id', '=', paymentId)
    .executeTakeFirst();
  const allocations = await db
    .selectFrom('fee_payment_allocations as fpa')
    .innerJoin('student_fee_charges as c', (j) => j.onRef('c.id', '=', 'fpa.student_fee_charge_id').onRef('c.institute_id', '=', 'fpa.institute_id'))
    .innerJoin('fee_heads as fh', (j) => j.onRef('fh.id', '=', 'c.fee_head_id').onRef('fh.organization_id', '=', 'c.organization_id'))
    .select([
      'fpa.id', 'fpa.student_fee_charge_id', 'fpa.allocated_amount',
      'c.course_year', 'c.charge_type', 'c.description',
      'fh.id as fee_head_id', 'fh.head_code', 'fh.head_name',
    ])
    .where('fpa.institute_id', '=', instId)
    .where('fpa.fee_payment_id', '=', paymentId)
    .orderBy('fpa.id')
    .execute();
  return { payment, receipt: receipt ?? null, allocations };
}

function flattenPayment(detail: Awaited<ReturnType<typeof loadPaymentDetail>>, replayed = false) {
  return {
    paymentId: Number(detail.payment.id),
    paymentNumber: detail.payment.payment_number,
    payment: detail.payment,
    receiptId: detail.receipt ? Number(detail.receipt.id) : null,
    receiptNumber: detail.receipt?.receipt_number ?? null,
    receipt: detail.receipt,
    allocations: detail.allocations,
    ...(replayed ? { replayed: true } : {}),
  };
}

function paymentInputFingerprint(body: z.infer<typeof paymentBody>, idempotencyKey: string): string {
  return requestFingerprint({
    student_fee_account_id: body.student_fee_account_id,
    amount: moneyString(body.amount),
    payment_method: body.payment_method,
    reference_number: body.reference_number ?? null,
    payer_name: body.payer_name ?? null,
    payment_date: body.payment_date ?? null,
    receipt_book_number: body.receipt_book_number ?? null,
    allocations: (body.allocations ?? []).map((a) => ({ charge_id: a.charge_id, amount: moneyString(a.amount) })),
    idempotency_key: idempotencyKey,
  });
}

export function registerFeeCollectionRoutes(app: FastifyInstance, config: Config): void {
  // ================= Cash drawers =================
  app.get('/orgs/:orgId/institutes/:instId/cash-drawers', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const query = z
      .object({ status: z.enum(['OPEN', 'CLOSED']).optional(), opened_by: id.optional(), date_from: isoDate.optional(), date_to: isoDate.optional() })
      .parse(request.query);
    let q = app.db
      .selectFrom('cash_drawer_sessions as d')
      .innerJoin('users as u', 'u.id', 'd.opened_by')
      .leftJoin('users as cu', 'cu.id', 'd.closed_by')
      .selectAll('d')
      .select(['u.name as opened_by_name', 'cu.name as closed_by_name'])
      .where('d.organization_id', '=', orgId)
      .where('d.institute_id', '=', instId)
      .orderBy('d.opened_at', 'desc')
      .orderBy('d.id', 'desc')
      .limit(200);
    if (query.status) q = q.where('d.status', '=', query.status);
    if (query.opened_by) q = q.where('d.opened_by', '=', query.opened_by);
    if (query.date_from) q = q.where(indianDateOf('d.opened_at'), '>=', query.date_from);
    if (query.date_to) q = q.where(indianDateOf('d.opened_at'), '<=', query.date_to);
    const sessions = await q.execute();
    const result = [];
    for (const session of sessions) {
      const expected = session.status === 'OPEN'
        ? centsToMoney(await drawerExpectedCents(app.db, session))
        : session.expected_closing_balance;
      result.push({ ...session, current_expected_balance: expected });
    }
    return { cashDrawers: result };
  });

  app.get('/orgs/:orgId/institutes/:instId/cash-drawers/current', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.collect');
    const session = await findOpenDrawer(app.db, instId, user.id);
    if (!session) return { drawer: null };
    const movements = await app.db
      .selectFrom('cash_drawer_movements')
      .selectAll()
      .where('institute_id', '=', instId)
      .where('cash_drawer_session_id', '=', session.id)
      .orderBy('id')
      .execute();
    const expected = centsToMoney(await drawerExpectedCents(app.db, session));
    return { drawer: { ...session, expected_closing_balance: expected, movements } };
  });

  app.post('/orgs/:orgId/institutes/:instId/cash-drawers', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.collect');
    const body = cashDrawerOpenBody.parse(request.body ?? {});
    const opening = moneyString(body.opening_balance ?? 0);
    const drawerId = await inTransaction(app.db, async (tx) => {
      const existing = await tx
        .selectFrom('cash_drawer_sessions')
        .select('id')
        .where('institute_id', '=', instId)
        .where('opened_by', '=', user.id)
        .where('status', '=', 'OPEN')
        .executeTakeFirst();
      if (existing) throw new AppError(409, 'DRAWER_ALREADY_OPEN', 'You already have an open cash drawer in this institute', { key: 'uq_open_drawer', cash_drawer_session_id: Number(existing.id) });
      const newId = insertedId(
        await tx
          .insertInto('cash_drawer_sessions')
          .values({
            organization_id: orgId,
            institute_id: instId,
            opened_by: user.id,
            opened_at: sql<Date>`UTC_TIMESTAMP()`,
            opening_balance: opening,
          })
          .executeTakeFirstOrThrow(),
      );
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'CASH_DRAWER_OPENED', entityType: 'cash_drawer_session', entityId: newId,
        newData: { opening_balance: opening },
      });
      return newId;
    });
    return reply.status(201).send({ cashDrawerSessionId: drawerId, drawerId, opening_balance: opening });
  });

  app.get('/orgs/:orgId/institutes/:instId/cash-drawers/:drawerId', async (request) => {
    const { orgId, instId, drawerId } = drawerParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const session = await app.db
      .selectFrom('cash_drawer_sessions as d')
      .innerJoin('users as u', 'u.id', 'd.opened_by')
      .leftJoin('users as cu', 'cu.id', 'd.closed_by')
      .selectAll('d')
      .select(['u.name as opened_by_name', 'cu.name as closed_by_name'])
      .where('d.organization_id', '=', orgId)
      .where('d.institute_id', '=', instId)
      .where('d.id', '=', drawerId)
      .executeTakeFirst();
    if (!session) throw notFound('Cash drawer');
    const movements = await app.db
      .selectFrom('cash_drawer_movements as m')
      .innerJoin('users as u', 'u.id', 'm.created_by')
      .selectAll('m')
      .select('u.name as created_by_name')
      .where('m.institute_id', '=', instId)
      .where('m.cash_drawer_session_id', '=', drawerId)
      .orderBy('m.id')
      .execute();
    const expected = session.status === 'OPEN'
      ? centsToMoney(await drawerExpectedCents(app.db, session))
      : session.expected_closing_balance;
    const summary = drawerSummary(
      { ...session, expected_closing_balance: expected ?? null },
      movements.map((m) => ({ movement_type: m.movement_type as string, amount: String(m.amount) })),
      expected ?? null,
    );
    return { drawer: { ...session, current_expected_balance: expected }, movements, summary };
  });

  app.post('/orgs/:orgId/institutes/:instId/cash-drawers/:drawerId/movements', async (request, reply) => {
    const { orgId, instId, drawerId } = drawerParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.collect');
    const body = cashDrawerMovementBody.parse(request.body);
    const result = await inTransaction(app.db, async (tx) => {
      const session = await tx
        .selectFrom('cash_drawer_sessions')
        .selectAll()
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', drawerId)
        .forUpdate()
        .executeTakeFirst();
      if (!session) throw notFound('Cash drawer');
      if (session.status !== 'OPEN') throw new AppError(422, 'DRAWER_CLOSED', 'This cash drawer is closed');
      if (Number(session.opened_by) !== user.id) throw new AppError(403, 'NOT_DRAWER_OWNER', 'Only the collector who opened this drawer can operate it');
      const amount = moneyString(body.amount);
      const isOut = body.movement_type !== 'ADJUSTMENT_IN';
      if (isOut) {
        const held = await drawerExpectedCents(tx, session);
        if (moneyToCents(amount) > held) {
          throw new AppError(422, 'INSUFFICIENT_DRAWER_CASH', 'Cash outflow cannot exceed the cash held in the drawer', {
            available: centsToMoney(held), requested: amount,
          });
        }
      }
      const movementId = await insertDrawerMovement(tx, {
        orgId, instId, sessionId: drawerId,
        movementType: body.movement_type,
        sourceType: body.movement_type === 'BANK_DEPOSIT_OUT' ? 'BANK_DEPOSIT' : 'MANUAL',
        sourceId: null,
        amount,
        reason: body.reason,
        createdBy: user.id,
      });
      const expected = centsToMoney(await drawerExpectedCents(tx, session));
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'CASH_DRAWER_MOVEMENT', entityType: 'cash_drawer_movement', entityId: movementId,
        newData: { cash_drawer_session_id: drawerId, ...body, amount, expected_closing_balance: expected },
      });
      return { movementId, expectedClosingBalance: expected };
    });
    return reply.status(201).send({ cashDrawerMovementId: result.movementId, ...result });
  });

  app.post('/orgs/:orgId/institutes/:instId/cash-drawers/:drawerId/close', async (request) => {
    const { orgId, instId, drawerId } = drawerParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.collect');
    const body = cashDrawerCloseBody.parse(request.body);
    const summary = await inTransaction(app.db, async (tx) => {
      const session = await tx
        .selectFrom('cash_drawer_sessions')
        .selectAll()
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', drawerId)
        .forUpdate()
        .executeTakeFirst();
      if (!session) throw notFound('Cash drawer');
      if (session.status !== 'OPEN') throw new AppError(422, 'DRAWER_CLOSED', 'This cash drawer is already closed');
      if (Number(session.opened_by) !== user.id) throw new AppError(403, 'NOT_DRAWER_OWNER', 'Only the collector who opened this drawer can close it');
      const expectedCents = await drawerExpectedCents(tx, session);
      const actualCents = moneyToCents(moneyString(body.actual_closing_balance));
      const differenceCents = actualCents - expectedCents;
      const note = body.closing_note?.trim() || null;
      if (differenceCents !== 0 && !note) {
        throw new AppError(422, 'CLOSING_NOTE_REQUIRED', 'A cash difference needs a closing note', {
          expected_closing_balance: centsToMoney(expectedCents), actual_closing_balance: centsToMoney(actualCents),
          difference_amount: centsToMoney(differenceCents), constraint: 'chk_cds_close',
        });
      }
      const expected = centsToMoney(expectedCents);
      const actual = centsToMoney(actualCents);
      const difference = centsToMoney(differenceCents);
      await tx
        .updateTable('cash_drawer_sessions')
        .set({
          status: 'CLOSED',
          closed_by: user.id,
          closed_at: sql<Date>`UTC_TIMESTAMP()`,
          expected_closing_balance: expected,
          actual_closing_balance: actual,
          difference_amount: difference,
          closing_note: note,
        })
        .where('institute_id', '=', instId)
        .where('id', '=', drawerId)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'CASH_DRAWER_CLOSED', entityType: 'cash_drawer_session', entityId: drawerId,
        oldData: { status: session.status }, newData: { status: 'CLOSED', expected_closing_balance: expected, actual_closing_balance: actual, difference_amount: difference, closing_note: note },
      });
      return { expected_closing_balance: expected, actual_closing_balance: actual, difference_amount: difference, closing_note: note };
    });
    return { ok: true, status: 'CLOSED', ...summary };
  });

  // ================= Payments =================
  app.get('/orgs/:orgId/institutes/:instId/fee-payments', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const query = z
      .object({
        account_id: id.optional(), student_id: id.optional(),
        payment_method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'DD', 'OTHER']).optional(),
        status: z.enum(['POSTED', 'REVERSED']).optional(),
        date_from: isoDate.optional(), date_to: isoDate.optional(),
        q: z.string().trim().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(1000).optional(),
      })
      .parse(request.query);
    let q = app.db
      .selectFrom('fee_payments as p')
      .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'p.student_fee_account_id').onRef('a.institute_id', '=', 'p.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'p.organization_id'))
      .innerJoin('users as u', 'u.id', 'p.collected_by')
      .leftJoin('fee_receipts as r', (j) => j.onRef('r.fee_payment_id', '=', 'p.id').onRef('r.institute_id', '=', 'p.institute_id'))
      .selectAll('p')
      .select([
        's.student_code', 's.full_name as student_name', 'e.status as enrollment_status',
        'u.name as collected_by_name', 'r.id as receipt_id', 'r.receipt_number', 'r.status as receipt_status',
      ])
      .where('p.organization_id', '=', orgId)
      .where('p.institute_id', '=', instId)
      .orderBy('p.payment_date', 'desc')
      .orderBy('p.id', 'desc')
      .limit(query.limit ?? 200);
    if (query.account_id) q = q.where('p.student_fee_account_id', '=', query.account_id);
    if (query.student_id) q = q.where('e.student_id', '=', query.student_id);
    if (query.payment_method) q = q.where('p.payment_method', '=', query.payment_method);
    if (query.status) q = q.where('p.status', '=', query.status);
    if (query.date_from) q = q.where(indianDateOf('p.payment_date'), '>=', query.date_from);
    if (query.date_to) q = q.where(indianDateOf('p.payment_date'), '<=', query.date_to);
    if (query.q) {
      const term = `%${query.q.replace(/[%_]/g, '\\$&')}%`;
      q = q.where((eb) => eb.or([
        eb('p.payment_number', 'like', term),
        eb('p.reference_number', 'like', term),
        eb('p.payer_name', 'like', term),
        eb('s.full_name', 'like', term),
        eb('s.student_code', 'like', term),
      ]));
    }
    return { payments: await q.execute() };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-payments', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.collect');
    const body = paymentBody.parse(request.body);
    const headerKey = request.headers['idempotency-key'];
    const headerValue = Array.isArray(headerKey) ? headerKey[0] : headerKey;
    const idempotencyKey = (body.idempotency_key ?? headerValue ?? '').trim();
    if (!idempotencyKey) throw new AppError(422, 'IDEMPOTENCY_KEY_REQUIRED', 'Send an idempotency_key or Idempotency-Key header');
    if (idempotencyKey.length > 100) throw new AppError(422, 'IDEMPOTENCY_KEY_TOO_LONG', 'Idempotency key is limited to 100 characters');
    const fingerprint = paymentInputFingerprint(body, idempotencyKey);

    async function replayExisting(db: PaymentDetailDb) {
      const existing = await db
        .selectFrom('fee_payments')
        .selectAll()
        .where('institute_id', '=', instId)
        .where('idempotency_key', '=', idempotencyKey)
        .executeTakeFirst();
      if (!existing) return null;
      if (existing.request_fingerprint !== fingerprint) {
        throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This idempotency key was already used with a different payment payload', {
          key: 'uq_payment_idempotency', payment_id: Number(existing.id),
        });
      }
      const detail = await loadPaymentDetail(db, instId, Number(existing.id));
      return flattenPayment(detail, true);
    }

    try {
      const result = await inTransaction(app.db, async (tx) => {
        const replay = await replayExisting(tx);
        if (replay) return replay;
        const account = await loadFeeAccount(tx, orgId, instId, body.student_fee_account_id, true);
        if (account.account_status !== 'OPEN') {
          // A trainee who has left may still pay what is due, never more.
          const dueCents = -(await accountCreditCents(tx, instId, Number(account.id)));
          if (dueCents <= 0) throw new AppError(422, 'ACCOUNT_CLOSED', 'This fee account is closed and has no dues');
          if (moneyToCents(moneyString(body.amount)) > dueCents) {
            throw new AppError(422, 'PAYMENT_ABOVE_DUES', 'A closed fee account accepts only the amount due', { due: centsToMoney(dueCents) });
          }
        }
        const reference = body.reference_number?.trim() || null;
        if (body.payment_method !== 'CASH' && !reference) {
          throw new AppError(422, 'PAYMENT_REFERENCE_REQUIRED', 'Non-cash payments need a reference number', { constraint: 'chk_pay_ref' });
        }
        const drawer = body.payment_method === 'CASH' ? await findOpenDrawer(tx, instId, user.id, true) : undefined;
        if (body.payment_method === 'CASH' && !drawer) {
          throw new AppError(422, 'CASH_DRAWER_REQUIRED', 'Open your cash drawer before collecting cash', { constraint: 'chk_pay_drawer' });
        }
        const amount = moneyString(body.amount);
        const amountCents = moneyToCents(amount);
        const allocation = await allocateToCharges(tx, {
          instId,
          accountId: Number(account.id),
          amountCents,
          requested: body.allocations,
        });
        const inst = await getInstitute(tx, orgId, instId);
        const paymentDate = toDateTime(body.payment_date) ?? new Date();
        if (paymentDate.getTime() > Date.now() && indianDate(paymentDate) > indianDate()) {
          throw new AppError(422, 'PAYMENT_DATE_IN_FUTURE', 'The payment date cannot be in the future');
        }
        const dateOnly = indianDate(paymentDate);
        const paymentNumber = await nextDocumentNumber(tx, {
          orgId, instId, docType: 'PAYMENT', prefix: docPrefix('PAY', inst.mis_code, dateOnly), date: dateOnly,
        });
        const paymentId = insertedId(
          await tx
            .insertInto('fee_payments')
            .values({
              organization_id: orgId,
              institute_id: instId,
              student_fee_account_id: Number(account.id),
              payment_number: paymentNumber,
              idempotency_key: idempotencyKey,
              request_fingerprint: fingerprint,
              amount,
              payment_method: body.payment_method,
              reference_number: reference,
              payer_name: body.payer_name ?? null,
              payment_date: paymentDate,
              status: 'POSTED',
              collected_by: user.id,
              cash_drawer_session_id: drawer ? Number(drawer.id) : null,
            })
            .executeTakeFirstOrThrow(),
        );
        if (allocation.lines.length > 0) {
          await tx
            .insertInto('fee_payment_allocations')
            .values(
              allocation.lines.map((line) => ({
                organization_id: orgId,
                institute_id: instId,
                fee_payment_id: paymentId,
                student_fee_charge_id: line.chargeId,
                allocated_amount: line.amount,
              })),
            )
            .execute();
        }
        await postLedger(tx, {
          orgId, instId, accountId: Number(account.id), entryType: 'PAYMENT', sourceType: 'PAYMENT', sourceId: paymentId,
          credit: amount, narration: `Payment ${paymentNumber} (${body.payment_method})`, postedBy: user.id,
        });
        if (drawer) {
          await insertDrawerMovement(tx, {
            orgId, instId, sessionId: Number(drawer.id), movementType: 'PAYMENT_IN', sourceType: 'PAYMENT', sourceId: paymentId,
            amount, reason: `Cash payment ${paymentNumber}`, createdBy: user.id,
          });
        }

        const studentTrade = await tx
          .selectFrom('student_fee_accounts as a')
          .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
          .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'a.organization_id'))
          .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'a.batch_id').onRef('b.institute_id', '=', 'a.institute_id'))
          .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
          .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
          .select(['s.full_name as student_name', 't.name as trade_name'])
          .where('a.id', '=', Number(account.id))
          .where('a.institute_id', '=', instId)
          .executeTakeFirstOrThrow();

        const headTotals = new Map<string, { head: string; head_name: string; amountCents: number }>();
        if (allocation.lines.length > 0) {
          const headRows = await tx
            .selectFrom('student_fee_charges as c')
            .innerJoin('fee_heads as fh', (j) => j.onRef('fh.id', '=', 'c.fee_head_id').onRef('fh.organization_id', '=', 'c.organization_id'))
            .select(['c.id', 'fh.head_code', 'fh.head_name'])
            .where('c.institute_id', '=', instId)
            .where('c.id', 'in', allocation.lines.map((l) => l.chargeId))
            .execute();
          const headByCharge = new Map(headRows.map((h) => [Number(h.id), h]));
          for (const line of allocation.lines) {
            const head = headByCharge.get(line.chargeId);
            if (!head) continue;
            const key = String(head.head_code);
            const current = headTotals.get(key) ?? { head: String(head.head_code), head_name: String(head.head_name), amountCents: 0 };
            current.amountCents += moneyToCents(line.amount);
            headTotals.set(key, current);
          }
        }
        const breakup = [...headTotals.values()].map((h) => ({ head: h.head, head_name: h.head_name, amount: centsToMoney(h.amountCents) }));
        const receiptNumber = await nextDocumentNumber(tx, {
          orgId, instId, docType: 'RECEIPT', prefix: docPrefix('RCT', inst.mis_code, dateOnly), date: dateOnly,
        });
        const receiptId = insertedId(
          await tx
            .insertInto('fee_receipts')
            .values({
              organization_id: orgId,
              institute_id: instId,
              fee_payment_id: paymentId,
              receipt_number: receiptNumber,
              receipt_book_number: body.receipt_book_number ?? null,
              received_amount: amount,
              payment_method: body.payment_method,
              payment_reference: reference,
              student_name_snapshot: String(studentTrade.student_name),
              trade_snapshot: String(studentTrade.trade_name),
              head_breakup_snapshot: JSON.stringify(breakup),
              issued_at: sql<Date>`UTC_TIMESTAMP()`,
              issued_by: user.id,
            })
            .executeTakeFirstOrThrow(),
        );
        await audit(tx, request, {
          organizationId: orgId, instituteId: instId, action: 'FEE_PAYMENT_POSTED', entityType: 'fee_payment', entityId: paymentId,
          newData: {
            payment_number: paymentNumber, receipt_id: receiptId, receipt_number: receiptNumber,
            student_fee_account_id: Number(account.id), amount, payment_method: body.payment_method,
            reference_number: reference, idempotency_key: idempotencyKey,
            allocations: allocation.lines, cash_drawer_session_id: drawer ? Number(drawer.id) : null,
          },
        });
        const detail = await loadPaymentDetail(tx, instId, paymentId);
        return flattenPayment(detail, false);
      });
      return reply.status(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      if (isDuplicateKey(error)) {
        const key = duplicateKeyName(error);
        if (key === 'uq_payment_idempotency' || key === 'uq_payment_tenant' || key === 'uq_payment_number') {
          const replay = await replayExisting(app.db);
          if (replay) return reply.status(200).send(replay);
        }
      }
      throw error;
    }
  });

  app.get('/orgs/:orgId/institutes/:instId/fee-payments/:paymentId', async (request) => {
    const { orgId, instId, paymentId } = paymentParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const detail = await loadPaymentDetail(app.db, instId, paymentId);
    const reversals = await app.db
      .selectFrom('fee_payment_reversals')
      .selectAll()
      .where('institute_id', '=', instId)
      .where('original_payment_id', '=', paymentId)
      .orderBy('id', 'desc')
      .execute();
    return { ...detail, reversals };
  });

  app.get('/orgs/:orgId/institutes/:instId/fee-payments/:paymentId/receipt', async (request) => {
    const { orgId, instId, paymentId } = paymentParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const detail = await loadPaymentDetail(app.db, instId, paymentId);
    if (!detail.receipt) throw notFound('Receipt');
    // The head of the printed receipt.
    const institute = await app.db
      .selectFrom('institutes as i')
      .innerJoin('organizations as o', 'o.id', 'i.organization_id')
      .innerJoin('districts as d', 'd.id', 'i.district_id')
      .innerJoin('states as st', 'st.id', 'i.state_id')
      .select(['i.official_name', 'i.logo_file_id', 'i.mis_code', 'i.address_line', 'i.village_city', 'i.pin_code', 'i.contact_number', 'i.email', 'd.name as district_name', 'st.name as state_name', 'o.legal_name as organization_name'])
      .where('i.organization_id', '=', orgId)
      .where('i.id', '=', instId)
      .executeTakeFirstOrThrow();
    const { logo_file_id, ...head } = institute;
    return { receipt: detail.receipt, payment: detail.payment, allocations: detail.allocations, institute: { ...head, logo_url: logo_file_id === null ? null : signedFileUrl(Number(logo_file_id), config).url } };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-payments/:paymentId/receipt/print', async (request) => {
    const { orgId, instId, paymentId } = paymentParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.view');
    const receipt = await inTransaction(app.db, async (tx) => {
      const row = await tx
        .selectFrom('fee_receipts')
        .selectAll()
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('fee_payment_id', '=', paymentId)
        .forUpdate()
        .executeTakeFirst();
      if (!row) throw notFound('Receipt');
      if (row.status !== 'ISSUED') throw new AppError(422, 'RECEIPT_VOID', 'A void receipt cannot be printed as valid');
      await tx
        .updateTable('fee_receipts')
        .set({ print_count: Number(row.print_count) + 1 })
        .where('institute_id', '=', instId)
        .where('id', '=', row.id)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_RECEIPT_PRINTED', entityType: 'fee_receipt', entityId: Number(row.id),
        newData: { print_count: Number(row.print_count) + 1, printed_by: user.id },
      });
      return { ...row, print_count: Number(row.print_count) + 1 };
    });
    return { receipt };
  });

  app.get('/orgs/:orgId/institutes/:instId/fee-receipts', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const query = z
      .object({
        status: z.enum(['ISSUED', 'VOID']).optional(),
        date_from: isoDate.optional(), date_to: isoDate.optional(),
        q: z.string().trim().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(1000).optional(),
      })
      .parse(request.query);
    let q = app.db
      .selectFrom('fee_receipts as r')
      .innerJoin('fee_payments as p', (j) => j.onRef('p.id', '=', 'r.fee_payment_id').onRef('p.institute_id', '=', 'r.institute_id'))
      .selectAll('r')
      .select(['p.payment_number', 'p.amount as payment_amount', 'p.status as payment_status', 'p.idempotency_key'])
      .where('r.organization_id', '=', orgId)
      .where('r.institute_id', '=', instId)
      .orderBy('r.issued_at', 'desc')
      .orderBy('r.id', 'desc')
      .limit(query.limit ?? 200);
    if (query.status) q = q.where('r.status', '=', query.status);
    if (query.date_from) q = q.where(indianDateOf('r.issued_at'), '>=', query.date_from);
    if (query.date_to) q = q.where(indianDateOf('r.issued_at'), '<=', query.date_to);
    if (query.q) {
      const term = `%${query.q.replace(/[%_]/g, '\\$&')}%`;
      q = q.where((eb) => eb.or([
        eb('r.receipt_number', 'like', term),
        eb('r.student_name_snapshot', 'like', term),
        eb('p.payment_number', 'like', term),
      ]));
    }
    return { receipts: await q.execute() };
  });

  app.get('/orgs/:orgId/institutes/:instId/fee-receipts/:receiptId', async (request) => {
    const { orgId, instId, receiptId } = receiptParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const receipt = await app.db
      .selectFrom('fee_receipts')
      .selectAll()
      .where('organization_id', '=', orgId)
      .where('institute_id', '=', instId)
      .where('id', '=', receiptId)
      .executeTakeFirst();
    if (!receipt) throw notFound('Receipt');
    const payment = await app.db
      .selectFrom('fee_payments')
      .selectAll()
      .where('institute_id', '=', instId)
      .where('id', '=', receipt.fee_payment_id)
      .executeTakeFirstOrThrow();
    return { receipt, payment };
  });
}
