import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import {
  applyAdvance,
  assertChargeWithinCap,
  centsToMoney,
  chargeBalances,
  moneyToCents,
  openFeeAccount,
  postLedger,
  postStructureYearCharges,
} from '../services/fees.js';
import {
  addDueUpdate,
  isoDateTime,
  loadFeeAccount,
  moneyString,
  positiveAmount,
  toDateTime,
} from './fees-shared.js';
import { id, instParams, isoDate } from './params.js';

export const feeAccountOpenBody = z.object({
  enrollment_id: id,
  opening_reason: z.string().trim().min(2).max(255).optional(),
});
export const feeChargeBody = z.object({
  fee_head_id: id,
  charge_type: z.enum(['MISC', 'LATE_FINE']),
  amount: positiveAmount,
  course_year: z.union([z.literal(1), z.literal(2)]).optional(),
  description: z.string().trim().min(1).max(255),
  charged_at: isoDateTime.optional(),
});
export const dueDateBody = z.object({
  next_due_date: isoDate.nullable(),
  reason: z.string().trim().min(2).max(500),
});
export const courseYearConfirmBody = z.object({
  training_start_date: isoDate.optional(),
  expected_end_date: isoDate.optional(),
});

const accountParams = z.object({ orgId: id, instId: id, accountId: id });
const batchCourseYearParams = z.object({ orgId: id, instId: id, batchId: id, courseYear: z.coerce.number().int().min(1).max(2) });
const accountQuery = z.object({
  session_id: id.optional(),
  batch_id: id.optional(),
  account_status: z.enum(['OPEN', 'CLOSED']).optional(),
  enrollment_status: z.enum(['PROVISIONAL', 'ACTIVE', 'COMPLETED', 'WITHDRAWN', 'CANCELLED', 'TRANSFERRED_OUT', 'DEACTIVATED']).optional(),
  student_id: id.optional(),
  q: z.string().trim().max(100).optional(),
  outstanding_only: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

interface EnrollmentContext {
  enrollmentId: number;
  studentId: number;
  batchId: number;
  currentCourseYear: number;
  admissionDate: string;
  categoryId: number | null;
  tradeId: number;
  sessionId: number;
}

async function loadEnrollmentContext(db: Database | Tx, orgId: number, instId: number, enrollmentId: number): Promise<EnrollmentContext> {
  const row = await db
    .selectFrom('enrollments as e')
    .innerJoin('admissions as a', (j) => j.onRef('a.id', '=', 'e.admission_id').onRef('a.institute_id', '=', 'e.institute_id'))
    .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'e.batch_id').onRef('b.institute_id', '=', 'e.institute_id'))
    .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
    .innerJoin('academic_intakes as i', 'i.id', 'b.academic_intake_id')
    .select([
      'e.id as enrollmentId', 'e.student_id as studentId', 'e.batch_id as batchId',
      'e.current_course_year as currentCourseYear',
      'a.admission_date', 'a.application_date', 'a.seat_category_id as categoryId',
      'u.cts_trade_id as tradeId', 'i.academic_session_id as sessionId',
    ])
    .where('e.organization_id', '=', orgId)
    .where('e.institute_id', '=', instId)
    .where('e.id', '=', enrollmentId)
    .executeTakeFirst();
  if (!row) throw notFound('Enrollment');
  return {
    enrollmentId: Number(row.enrollmentId),
    studentId: Number(row.studentId),
    batchId: Number(row.batchId),
    currentCourseYear: Number(row.currentCourseYear),
    admissionDate: row.admission_date ?? row.application_date,
    categoryId: row.categoryId === null ? null : Number(row.categoryId),
    tradeId: Number(row.tradeId),
    sessionId: Number(row.sessionId),
  };
}

/** New training dates must still cover the attendance taken; calendar days nobody used are dropped. */
async function fitAttendance(tx: Tx, instId: number, courseYearId: number, start: string, end: string): Promise<void> {
  const mark = await tx
    .selectFrom('trainee_attendance')
    .select('attendance_date')
    .where('institute_id', '=', instId)
    .where('batch_course_year_id', '=', courseYearId)
    .where((eb) => eb.or([eb('attendance_date', '<', start), eb('attendance_date', '>', end)]))
    .limit(1)
    .executeTakeFirst();
  const total = await tx
    .selectFrom('trainee_attendance_monthly')
    .select('month_start')
    .where('institute_id', '=', instId)
    .where('batch_course_year_id', '=', courseYearId)
    .where((eb) => eb.or([eb(sql<string>`LAST_DAY(month_start)`, '<', start), eb('month_start', '>', end)]))
    .limit(1)
    .executeTakeFirst();
  if (mark || total) {
    throw new AppError(422, 'ATTENDANCE_OUTSIDE_DATES', 'Attendance is already recorded outside these training dates', { date: mark?.attendance_date ?? total?.month_start });
  }
  await tx
    .deleteFrom('batch_working_days')
    .where('institute_id', '=', instId)
    .where('batch_course_year_id', '=', courseYearId)
    .where((eb) => eb.or([eb('work_date', '<', start), eb('work_date', '>', end)]))
    .execute();
}

export function registerFeeAccountRoutes(app: FastifyInstance): void {
  app.get('/orgs/:orgId/institutes/:instId/fee-accounts', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const query = accountQuery.parse(request.query);
    let q = app.db
      .selectFrom('student_fee_accounts as a')
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'a.organization_id'))
      .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'a.batch_id').onRef('b.institute_id', '=', 'a.institute_id'))
      .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .innerJoin('academic_sessions as sess', 'sess.id', 'a.academic_session_id')
      .innerJoin('fee_structures as fs', (j) => j.onRef('fs.id', '=', 'a.fee_structure_id').onRef('fs.organization_id', '=', 'a.organization_id'))
      .leftJoin('v_fee_account_balances as v', (j) => j.onRef('v.student_fee_account_id', '=', 'a.id').onRef('v.institute_id', '=', 'a.institute_id'))
      .select([
        'a.id', 'a.organization_id', 'a.institute_id', 'a.enrollment_id', 'a.fee_structure_id', 'a.batch_id',
        'a.academic_session_id', 'a.account_status', 'a.next_due_date', 'a.opening_reason', 'a.created_at',
        'e.status as enrollment_status', 'e.current_course_year', 'e.prn',
        's.student_code', 's.full_name as student_name', 's.mobile',
        'b.batch_code', 't.name as trade_name', 'sess.label as session_label',
        'fs.structure_code', 'fs.structure_name', 'fs.version_no as structure_version',
        'v.total_debit', 'v.total_credit', 'v.balance',
      ])
      .where('a.organization_id', '=', orgId)
      .where('a.institute_id', '=', instId);
    if (query.session_id) q = q.where('a.academic_session_id', '=', query.session_id);
    if (query.batch_id) q = q.where('a.batch_id', '=', query.batch_id);
    if (query.account_status) q = q.where('a.account_status', '=', query.account_status);
    if (query.enrollment_status) q = q.where('e.status', '=', query.enrollment_status);
    if (query.student_id) q = q.where('e.student_id', '=', query.student_id);
    if (query.outstanding_only === 'true') q = q.where(sql<boolean>`v.balance > 0`);
    if (query.q) {
      const term = `%${query.q.replace(/[%_]/g, '\\$&')}%`;
      q = q.where((eb) => eb.or([
        eb('s.full_name', 'like', term),
        eb('s.student_code', 'like', term),
        eb('s.mobile', 'like', term),
        eb('b.batch_code', 'like', term),
      ]));
    }
    const { total } = await q.clearSelect().select(({ fn }) => fn.countAll<number>().as('total')).executeTakeFirstOrThrow();
    const feeAccounts = await q.orderBy('a.created_at', 'desc').orderBy('a.id', 'desc').limit(query.limit ?? 200).offset(query.offset ?? 0).execute();
    return { feeAccounts, total: Number(total) };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-accounts', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = feeAccountOpenBody.parse(request.body);
    const opened = await inTransaction(app.db, async (tx) => {
      const context = await loadEnrollmentContext(tx, orgId, instId, body.enrollment_id);
      const enrollment = await tx
        .selectFrom('enrollments')
        .select(['id', 'status'])
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', body.enrollment_id)
        .forUpdate()
        .executeTakeFirstOrThrow();
      if (!['PROVISIONAL', 'ACTIVE', 'COMPLETED'].includes(enrollment.status)) {
        throw new AppError(422, 'INVALID_ENROLLMENT_STATUS', 'A fee account can be opened only for a live or completed enrollment', { status: enrollment.status });
      }
      const existing = await tx
        .selectFrom('student_fee_accounts')
        .select('id')
        .where('institute_id', '=', instId)
        .where('enrollment_id', '=', body.enrollment_id)
        .executeTakeFirst();
      if (existing) throw new AppError(409, 'ALREADY_OPEN', 'This enrollment already has a fee account', { key: 'uq_fee_account_enrollment', fee_account_id: Number(existing.id) });
      const batchCourseYear = await tx
        .selectFrom('batch_course_years')
        .select('id')
        .where('institute_id', '=', instId)
        .where('batch_id', '=', context.batchId)
        .where('course_year', '=', context.currentCourseYear)
        .executeTakeFirst();
      const account = await openFeeAccount(tx, {
        orgId,
        instId,
        enrollmentId: context.enrollmentId,
        batchId: context.batchId,
        batchCourseYearId: batchCourseYear ? Number(batchCourseYear.id) : null,
        academicSessionId: context.sessionId,
        admissionDate: context.admissionDate,
        tradeId: context.tradeId,
        categoryId: context.categoryId,
        courseYear: context.currentCourseYear,
        createdBy: user.id,
      });
      if (!account) {
        throw new AppError(422, 'NO_FEE_STRUCTURE', 'No active fee structure applies to this enrollment on the admission date', { admission_date: context.admissionDate, trade_id: context.tradeId, category_id: context.categoryId });
      }
      if (body.opening_reason) {
        await tx.updateTable('student_fee_accounts').set({ opening_reason: body.opening_reason }).where('institute_id', '=', instId).where('id', '=', account.accountId).execute();
      }
      await addDueUpdate(tx, {
        orgId, instId, accountId: account.accountId, previousDueDate: null, nextDueDate: null,
        changeSource: 'ACCOUNT_OPEN', reason: body.opening_reason ?? 'Fee account opened', updatedBy: user.id,
      });
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_ACCOUNT_OPENED', entityType: 'student_fee_account', entityId: account.accountId,
        newData: { enrollment_id: body.enrollment_id, fee_structure_id: account.structureId, charged_amount: centsToMoney(account.chargedCents) },
      });
      return account;
    });
    return reply.status(201).send({
      feeAccountId: opened.accountId,
      feeStructureId: opened.structureId,
      chargedAmount: centsToMoney(opened.chargedCents),
      chargedCents: opened.chargedCents,
    });
  });

  app.get('/orgs/:orgId/institutes/:instId/fee-accounts/:accountId', async (request) => {
    const { orgId, instId, accountId } = accountParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const base = await app.db
      .selectFrom('student_fee_accounts as a')
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'a.organization_id'))
      .innerJoin('admissions as adm', (j) => j.onRef('adm.id', '=', 'e.admission_id').onRef('adm.institute_id', '=', 'e.institute_id'))
      .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'a.batch_id').onRef('b.institute_id', '=', 'a.institute_id'))
      .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .innerJoin('academic_sessions as sess', 'sess.id', 'a.academic_session_id')
      .innerJoin('fee_structures as fs', (j) => j.onRef('fs.id', '=', 'a.fee_structure_id').onRef('fs.organization_id', '=', 'a.organization_id'))
      .leftJoin('v_fee_account_balances as v', (j) => j.onRef('v.student_fee_account_id', '=', 'a.id').onRef('v.institute_id', '=', 'a.institute_id'))
      .selectAll('a')
      .select([
        'e.status as enrollment_status', 'e.current_course_year', 'e.prn', 'e.enrolled_at', 'e.confirmed_at',
        's.student_code', 's.full_name as student_name', 's.father_name', 's.mobile', 's.date_of_birth',
        'adm.application_number', 'adm.admission_date', 'adm.seat_category_id',
        'b.batch_code', 't.id as trade_id', 't.name as trade_name', 'sess.label as session_label',
        'fs.structure_code', 'fs.structure_name', 'fs.version_no as structure_version',
        'v.total_debit', 'v.total_credit', 'v.balance',
      ])
      .where('a.organization_id', '=', orgId)
      .where('a.institute_id', '=', instId)
      .where('a.id', '=', accountId)
      .executeTakeFirst();
    if (!base) throw notFound('Fee account');

    const balances = await chargeBalances(app.db, instId, accountId);
    const balanceMap = new Map(balances.map((b) => [b.chargeId, b]));
    const chargeRows = await app.db
      .selectFrom('student_fee_charges as c')
      .innerJoin('fee_heads as fh', (j) => j.onRef('fh.id', '=', 'c.fee_head_id').onRef('fh.organization_id', '=', 'c.organization_id'))
      .select([
        'c.id', 'c.fee_head_id', 'c.source_structure_item_id', 'c.batch_course_year_id', 'c.course_year',
        'c.charge_type', 'c.description', 'c.amount', 'c.charged_at', 'c.created_at',
        'fh.head_code', 'fh.head_name',
      ])
      .where('c.institute_id', '=', instId)
      .where('c.student_fee_account_id', '=', accountId)
      .orderBy('c.charged_at')
      .orderBy('c.id')
      .execute();
    const charges = chargeRows.map((c) => {
      const b = balanceMap.get(Number(c.id));
      return {
        ...c,
        outstanding_amount: centsToMoney(b?.outstandingCents ?? 0),
        outstanding_cents: b?.outstandingCents ?? 0,
      };
    });

    const ledger = await app.db
      .selectFrom('student_fee_ledger_entries')
      .select(['id', 'entry_type', 'source_type', 'source_id', 'debit_amount', 'credit_amount', 'narration', 'posted_at', 'posted_by'])
      .where('institute_id', '=', instId)
      .where('student_fee_account_id', '=', accountId)
      .orderBy('posted_at', 'desc')
      .orderBy('id', 'desc')
      .limit(500)
      .execute();
    const payments = await app.db
      .selectFrom('fee_payments as p')
      .leftJoin('fee_receipts as r', (j) => j.onRef('r.fee_payment_id', '=', 'p.id').onRef('r.institute_id', '=', 'p.institute_id'))
      .select([
        'p.id', 'p.payment_number', 'p.amount', 'p.payment_method', 'p.reference_number', 'p.payer_name',
        'p.payment_date', 'p.status', 'p.collected_by', 'p.cash_drawer_session_id', 'p.created_at',
        'r.id as receipt_id', 'r.receipt_number', 'r.status as receipt_status',
      ])
      .where('p.institute_id', '=', instId)
      .where('p.student_fee_account_id', '=', accountId)
      .orderBy('p.payment_date', 'desc')
      .orderBy('p.id', 'desc')
      .execute();
    const waivers = await app.db
      .selectFrom('fee_waivers')
      .selectAll()
      .where('institute_id', '=', instId)
      .where('student_fee_account_id', '=', accountId)
      .orderBy('id', 'desc')
      .execute();
    const refunds = await app.db
      .selectFrom('fee_refunds')
      .selectAll()
      .where('institute_id', '=', instId)
      .where('student_fee_account_id', '=', accountId)
      .orderBy('id', 'desc')
      .execute();
    const adjustments = await app.db
      .selectFrom('student_fee_charge_adjustments as adj')
      .innerJoin('student_fee_charges as c', (j) => j.onRef('c.id', '=', 'adj.student_fee_charge_id').onRef('c.institute_id', '=', 'adj.institute_id'))
      .selectAll('adj')
      .where('adj.institute_id', '=', instId)
      .where('c.student_fee_account_id', '=', accountId)
      .orderBy('adj.id', 'desc')
      .execute();
    const reversals = await app.db
      .selectFrom('fee_payment_reversals as rv')
      .innerJoin('fee_payments as p', (j) => j.onRef('p.id', '=', 'rv.original_payment_id').onRef('p.institute_id', '=', 'rv.institute_id'))
      .selectAll('rv')
      .where('rv.institute_id', '=', instId)
      .where('p.student_fee_account_id', '=', accountId)
      .orderBy('rv.id', 'desc')
      .execute();
    const dueUpdates = await app.db
      .selectFrom('fee_due_updates')
      .selectAll()
      .where('institute_id', '=', instId)
      .where('student_fee_account_id', '=', accountId)
      .orderBy('id', 'desc')
      .limit(100)
      .execute();

    return {
      account: base,
      balance: {
        total_debit: base.total_debit ?? '0.00',
        total_credit: base.total_credit ?? '0.00',
        balance: base.balance ?? '0.00',
      },
      charges,
      ledger,
      payments,
      waivers,
      refunds,
      adjustments,
      reversals,
      dueUpdates,
    };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/charges', async (request, reply) => {
    const { orgId, instId, accountId } = accountParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = feeChargeBody.parse(request.body);
    const chargeId = await inTransaction(app.db, async (tx) => {
      const account = await loadFeeAccount(tx, orgId, instId, accountId, true);
      if (account.account_status !== 'OPEN') {
        throw new AppError(422, 'ACCOUNT_CLOSED', 'Cannot add a charge to a closed fee account');
      }
      const head = await tx
        .selectFrom('fee_heads')
        .select(['id', 'status'])
        .where('organization_id', '=', orgId)
        .where('id', '=', body.fee_head_id)
        .executeTakeFirst();
      if (!head) throw new AppError(422, 'UNKNOWN_FEE_HEAD', 'Fee head not found in this organization');
      if (head.status !== 'ACTIVE') throw new AppError(422, 'FEE_HEAD_INACTIVE', 'Fee head is inactive');
      const amount = moneyString(body.amount);
      const courseYear = body.course_year ?? 1;
      if (body.charge_type === 'MISC') await assertChargeWithinCap(tx, { orgId, instId, accountId, courseYear, addCents: moneyToCents(amount) });
      const chargedAt = toDateTime(body.charged_at) ?? new Date();
      const newId = insertedId(
        await tx
          .insertInto('student_fee_charges')
          .values({
            organization_id: orgId,
            institute_id: instId,
            student_fee_account_id: accountId,
            fee_head_id: body.fee_head_id,
            source_structure_item_id: null,
            batch_course_year_id: null,
            course_year: courseYear,
            charge_type: body.charge_type,
            description: body.description,
            amount,
            charged_at: chargedAt,
            created_by: user.id,
          })
          .executeTakeFirstOrThrow(),
      );
      await postLedger(tx, {
        orgId, instId, accountId, entryType: 'CHARGE', sourceType: 'CHARGE', sourceId: newId,
        debit: amount, narration: `${body.charge_type}: ${body.description}`, postedBy: user.id,
      });
      await applyAdvance(tx, { orgId, instId, accountId });
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_CHARGE_CREATED', entityType: 'student_fee_charge', entityId: newId,
        newData: { ...body, amount, student_fee_account_id: accountId },
      });
      return newId;
    });
    return reply.status(201).send({ chargeId });
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/year2-charges', async (request) => {
    const { orgId, instId, accountId } = accountParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const result = await inTransaction(app.db, async (tx) => {
      const account = await loadFeeAccount(tx, orgId, instId, accountId, true);
      if (account.account_status !== 'OPEN') throw new AppError(422, 'ACCOUNT_CLOSED', 'Cannot charge a closed fee account');
      const year2 = await tx
        .selectFrom('batch_course_years')
        .select(['id', 'planning_status'])
        .where('institute_id', '=', instId)
        .where('batch_id', '=', account.batch_id)
        .where('course_year', '=', 2)
        .executeTakeFirst();
      if (!year2) throw new AppError(422, 'YEAR2_NOT_FOUND', 'This batch has no Year 2 course-year record');
      if (!['CONFIRMED', 'COMPLETED'].includes(year2.planning_status)) {
        throw new AppError(422, 'YEAR2_NOT_CONFIRMED', 'Confirm the batch course year before posting Year 2 charges', { planning_status: year2.planning_status });
      }
      const posted = await postStructureYearCharges(tx, { orgId, instId, accountId, courseYear: 2, createdBy: user.id });
      if (posted.posted > 0) {
        await addDueUpdate(tx, {
          orgId, instId, accountId, previousDueDate: account.next_due_date, nextDueDate: account.next_due_date,
          changeSource: 'YEAR2_CHARGE', reason: `Year 2 charges posted (${posted.posted} items)`, updatedBy: user.id,
        });
      }
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'YEAR2_CHARGES_POSTED', entityType: 'student_fee_account', entityId: accountId,
        newData: { posted: posted.posted, charged_amount: centsToMoney(posted.chargedCents) },
      });
      return posted;
    });
    return { posted: result.posted, chargedAmount: centsToMoney(result.chargedCents), chargedCents: result.chargedCents };
  });

  app.patch('/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/due-date', async (request) => {
    const { orgId, instId, accountId } = accountParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = dueDateBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const account = await loadFeeAccount(tx, orgId, instId, accountId, true);
      await tx
        .updateTable('student_fee_accounts')
        .set({ next_due_date: body.next_due_date })
        .where('institute_id', '=', instId)
        .where('id', '=', accountId)
        .execute();
      await addDueUpdate(tx, {
        orgId, instId, accountId, previousDueDate: account.next_due_date, nextDueDate: body.next_due_date,
        changeSource: 'MANUAL', reason: body.reason, updatedBy: user.id,
      });
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'FEE_DUE_DATE_UPDATED', entityType: 'student_fee_account', entityId: accountId,
        oldData: { next_due_date: account.next_due_date }, newData: { next_due_date: body.next_due_date, reason: body.reason },
      });
    });
    return { ok: true, next_due_date: body.next_due_date };
  });

  /** One due date for everyone in a batch who still owes something. */
  app.post('/orgs/:orgId/institutes/:instId/batches/:batchId/fee-due-date', async (request) => {
    const { orgId, instId, batchId } = z.object({ orgId: id, instId: id, batchId: id }).parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = dueDateBody.parse(request.body);
    const updated = await inTransaction(app.db, async (tx) => {
      const batch = await tx.selectFrom('batches').select('id').where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', batchId).executeTakeFirst();
      if (!batch) throw notFound('Batch');
      // forUpdate() without a table name: MariaDB does not know FOR UPDATE OF.
      const accounts = await tx.selectFrom('student_fee_accounts as a')
        .select(['a.id', 'a.next_due_date'])
        .where('a.institute_id', '=', instId).where('a.batch_id', '=', batchId).where('a.account_status', '=', 'OPEN')
        .where((eb) => eb.exists(eb.selectFrom('v_fee_account_balances as v').select('v.balance').whereRef('v.institute_id', '=', 'a.institute_id').whereRef('v.student_fee_account_id', '=', 'a.id').where('v.balance', '>', '0')))
        .forUpdate().execute();
      const changed = accounts.filter((a) => a.next_due_date !== body.next_due_date);
      if (changed.length === 0) return 0;
      await tx.updateTable('student_fee_accounts').set({ next_due_date: body.next_due_date }).where('institute_id', '=', instId).where('id', 'in', changed.map((a) => a.id)).execute();
      for (const a of changed) {
        await addDueUpdate(tx, { orgId, instId, accountId: Number(a.id), previousDueDate: a.next_due_date, nextDueDate: body.next_due_date, changeSource: 'MANUAL', reason: body.reason, updatedBy: user.id });
      }
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'FEE_DUE_DATE_UPDATED', entityType: 'batch', entityId: batchId, newData: { ...body, accounts: changed.length } });
      return changed.length;
    });
    return { updated };
  });

  app.post('/orgs/:orgId/institutes/:instId/batches/:batchId/course-years/:courseYear/confirm', async (request, reply) => {
    const { orgId, instId, batchId, courseYear } = batchCourseYearParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = courseYearConfirmBody.parse(request.body ?? {});
    const result = await inTransaction(app.db, async (tx) => {
      const batch = await tx
        .selectFrom('batches')
        .select(['id', 'batch_code'])
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .where('id', '=', batchId)
        .executeTakeFirst();
      if (!batch) throw notFound('Batch');
      const courseYearRow = await tx
        .selectFrom('batch_course_years')
        .selectAll()
        .where('institute_id', '=', instId)
        .where('batch_id', '=', batchId)
        .where('course_year', '=', courseYear)
        .forUpdate()
        .executeTakeFirst();
      if (!courseYearRow) throw notFound('Batch course year');
      const startDate = body.training_start_date ?? courseYearRow.training_start_date;
      const endDate = body.expected_end_date ?? courseYearRow.expected_end_date;
      if (!startDate || !endDate) {
        throw new AppError(422, 'COURSE_YEAR_DATES_REQUIRED', 'Provide both training_start_date and expected_end_date to confirm the course year');
      }
      if (endDate < startDate) {
        throw new AppError(422, 'INVALID_COURSE_YEAR_DATES', 'expected_end_date must be on or after training_start_date', { constraint: 'chk_bcy_dates' });
      }
      if (courseYearRow.planning_status !== 'PLANNED') await fitAttendance(tx, instId, Number(courseYearRow.id), startDate, endDate);
      if (courseYearRow.planning_status === 'PLANNED') {
        await tx
          .updateTable('batch_course_years')
          .set({ planning_status: 'CONFIRMED', training_start_date: startDate, expected_end_date: endDate })
          .where('institute_id', '=', instId)
          .where('id', '=', courseYearRow.id)
          .execute();
      } else if (body.training_start_date || body.expected_end_date) {
        await tx
          .updateTable('batch_course_years')
          .set({ training_start_date: startDate, expected_end_date: endDate })
          .where('institute_id', '=', instId)
          .where('id', '=', courseYearRow.id)
          .execute();
      }

      // Confirming Year 2 moves the batch's trainees into it, with or without a fee account.
      let promoted: { id: number; status: string }[] = [];
      if (courseYear === 2) {
        promoted = (await tx
          .selectFrom('enrollments')
          .select(['id', 'status'])
          .where('organization_id', '=', orgId)
          .where('institute_id', '=', instId)
          .where('batch_id', '=', batchId)
          .where('status', 'in', ['PROVISIONAL', 'ACTIVE'])
          .where('current_course_year', '=', 1)
          .forUpdate()
          .execute()).map((e) => ({ id: Number(e.id), status: e.status }));
        if (promoted.length > 0) {
          await tx.updateTable('enrollments').set({ current_course_year: 2 }).where('institute_id', '=', instId).where('id', 'in', promoted.map((e) => e.id)).execute();
          await tx.insertInto('enrollment_status_history').values(promoted.map((e) => ({
            organization_id: orgId, institute_id: instId, enrollment_id: e.id, from_status: e.status, to_status: e.status,
            from_course_year: 1, to_course_year: 2, reason: 'Year 2 confirmed for the batch', changed_by: user.id,
          }))).execute();
        }
      }

      const accounts = await tx
        .selectFrom('student_fee_accounts as a')
        .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
        .select(['a.id', 'a.enrollment_id'])
        .where('a.organization_id', '=', orgId)
        .where('a.institute_id', '=', instId)
        .where('a.batch_id', '=', batchId)
        .where('a.account_status', '=', 'OPEN')
        .where('e.status', 'in', ['PROVISIONAL', 'ACTIVE'])
        // Someone who joined in Year 2 never owes Year 1.
        .where('e.current_course_year', '=', courseYear)
        .orderBy('a.id')
        .execute();

      const bulkOperationId = insertedId(
        await tx
          .insertInto('bulk_operations')
          .values({
            organization_id: orgId,
            institute_id: instId,
            operation_type: courseYear === 2 ? 'YEAR2_FEE_POSTING' : 'COURSE_YEAR_FEE_POSTING',
            parameters: JSON.stringify({ batch_id: batchId, course_year: courseYear, training_start_date: startDate, expected_end_date: endDate }),
            status: 'RUNNING',
            total_items: accounts.length,
            requested_by: user.id,
            started_at: sql<Date>`UTC_TIMESTAMP()`,
          })
          .executeTakeFirstOrThrow(),
      );

      let postedCharges = 0;
      let chargedCents = 0;
      let succeeded = 0;
      let failed = 0;
      for (const account of accounts) {
        try {
          const posted = await postStructureYearCharges(tx, {
            orgId, instId, accountId: Number(account.id), courseYear: courseYear as 1 | 2, createdBy: user.id,
          });
          postedCharges += posted.posted;
          chargedCents += posted.chargedCents;
          succeeded += 1;
          await tx
            .insertInto('bulk_operation_items')
            .values({
              institute_id: instId,
              bulk_operation_id: bulkOperationId,
              entity_type: 'FEE_ACCOUNT',
              entity_id: account.id,
              status: 'SUCCEEDED',
              processed_at: sql<Date>`UTC_TIMESTAMP()`,
            })
            .execute();
        } catch (error) {
          failed += 1;
          await tx
            .insertInto('bulk_operation_items')
            .values({
              institute_id: instId,
              bulk_operation_id: bulkOperationId,
              entity_type: 'FEE_ACCOUNT',
              entity_id: account.id,
              status: 'FAILED',
              error_code: error instanceof AppError ? error.code : 'POSTING_FAILED',
              error_message: String((error as Error).message).slice(0, 500),
              processed_at: sql<Date>`UTC_TIMESTAMP()`,
            })
            .execute();
        }
      }
      const status = failed === 0 ? 'COMPLETED' : (succeeded === 0 ? 'FAILED' : 'PARTIAL');
      await tx
        .updateTable('bulk_operations')
        .set({ status, succeeded_items: succeeded, failed_items: failed, finished_at: sql<Date>`UTC_TIMESTAMP()` })
        .where('institute_id', '=', instId)
        .where('id', '=', bulkOperationId)
        .execute();
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'BATCH_COURSE_YEAR_CONFIRMED', entityType: 'batch_course_year', entityId: Number(courseYearRow.id),
        newData: { batch_id: batchId, course_year: courseYear, training_start_date: startDate, expected_end_date: endDate, bulk_operation_id: bulkOperationId, posted_charges: postedCharges, promoted_trainees: promoted.length },
      });
      return { bulkOperationId, status, totalItems: accounts.length, succeededItems: succeeded, failedItems: failed, postedCharges, chargedCents, promoted: promoted.length };
    });
    return reply.status(201).send({
      bulkOperationId: result.bulkOperationId,
      status: result.status,
      totalItems: result.totalItems,
      succeededItems: result.succeededItems,
      failedItems: result.failedItems,
      postedCharges: result.postedCharges,
      promotedTrainees: result.promoted,
      chargedAmount: centsToMoney(result.chargedCents),
    });
  });
}
