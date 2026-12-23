import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { requirePlatformAdmin } from '../auth/context.js';
import { inTransaction, insertedId } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { defined, id, isoDate } from './params.js';

const pct = z.number().min(0).max(100);

const tradeFields = {
  dgt_trade_code: z.string().trim().min(2).max(30),
  name: z.string().trim().min(2).max(150),
  name_hi: z.string().trim().max(150).nullish(),
  sector: z.string().trim().max(100).nullish(),
  trade_type: z.enum(['ENGINEERING', 'NON_ENGINEERING']),
  duration_months: z.union([z.literal(6), z.literal(12), z.literal(24)]),
  min_qualification: z.enum(['8TH', '10TH', '12TH']),
  tenth_subject_rule: z.enum(['ANY', 'SCIENCE_MATHS', 'SCIENCE_MATHS_OR_VOCATIONAL']).optional(),
  min_age_years: z.number().int().min(14).max(40).optional(),
  curriculum_version: z.string().trim().max(30).nullish(),
  nsqf_level: z.number().multipleOf(0.5).min(1).max(8).nullish(),
  seats_per_unit: z.number().int().min(1).max(60),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
};
export const tradeBody = z.object(tradeFields);
export const tradeUpdate = z.object(tradeFields).partial().strict();

const subjectFields = {
  cts_trade_id: id,
  course_year: z.union([z.literal(1), z.literal(2)]),
  subject_code: z.string().trim().min(1).max(30),
  name: z.string().trim().min(2).max(150),
  assessment_type: z.enum([
    'TRADE_THEORY', 'WORKSHOP_CALC_SCIENCE', 'ENGINEERING_DRAWING', 'EMPLOYABILITY_SKILLS',
    'TRADE_PRACTICAL', 'FORMATIVE', 'OJT_PROJECT', 'OTHER',
  ]),
  max_marks: z.number().int().min(1).max(1000),
  pass_marks: z.number().int().min(0).max(999),
  effective_from_session_id: id.nullish(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
};
export const subjectBody = z.object(subjectFields);
export const subjectUpdate = z.object(subjectFields).omit({ cts_trade_id: true }).partial().strict();

const sessionFields = {
  session_year: z.number().int().min(2000).max(2100),
  session_code: z.string().trim().min(1).max(20),
  label: z.string().trim().min(1).max(20),
};
export const sessionBody = z.object(sessionFields);
export const sessionUpdate = z.object(sessionFields).partial().strict();

const cycleFields = {
  code: z.string().trim().min(3).max(40),
  name: z.string().trim().min(2).max(150),
  cycle_type: z.enum(['MAINS', 'SUPPLEMENTARY', 'LEFTOVER']),
  training_pattern: z.enum(['REGULAR', 'BATCH_I', 'BATCH_II', 'ALL']).optional(),
  eligibility_entry_start: isoDate,
  eligibility_entry_end: isoDate,
  exam_start_date: isoDate.nullish(),
  exam_end_date: isoDate.nullish(),
  min_attendance_pct: pct.optional(),
  min_makeup_attendance_pct: pct.nullish(),
  min_fa_pct: pct.optional(),
  fa_max_marks: z.number().int().min(1).max(1000).nullish(),
  cbt_fee_required: z.boolean().optional(),
  cbt_fee_per_trainee: z.number().min(0).max(100000).nullish(),
  min_learning_hours: z.number().int().min(0).max(10000).nullish(),
  min_ojt_hours: z.number().int().min(0).max(10000).nullish(),
  practical_fee_required: z.boolean().optional(),
  source_order_reference: z.string().trim().min(3).max(255),
};
export const cycleBody = z.object(cycleFields);
export const cycleUpdate = z.object(cycleFields).partial().strict();

const tradeParams = z.object({ tradeId: id });
const subjectParams = z.object({ subjectId: id });
const sessionParams = z.object({ sessionId: id });
const cycleParams = z.object({ cycleId: id });

// — SaaS plans —
const planFields = {
  code: z.string().trim().regex(/^[A-Z0-9_-]{2,40}$/, 'Use capital letters, digits, underscore or hyphen'),
  name: z.string().trim().min(2).max(100),
  billing_cycle: z.enum(['MONTHLY', 'QUARTERLY', 'YEARLY']),
  price: z.number().min(0).max(99_999_999.99),
  currency: z.string().trim().length(3).optional(),
  max_institutes: z.number().int().min(1).nullish(),
  max_students: z.number().int().min(1).nullish(),
  max_users: z.number().int().min(1).nullish(),
  trial_days: z.number().int().min(0).max(365).optional(),
  is_public: z.boolean().optional(),
  status: z.enum(['ACTIVE', 'RETIRED']).optional(),
  features: z
    .array(
      z.object({
        feature_code: z.string().trim().min(2).max(60),
        is_enabled: z.boolean().optional(),
        limit_value: z.number().int().min(0).nullish(),
      }),
    )
    .max(100)
    .optional(),
};
export const planBody = z.object(planFields);
export const planUpdate = z.object(planFields).omit({ code: true }).partial().strict();

// — Academic intakes (with source-order date history) —
const intakeFields = {
  academic_session_id: id,
  training_pattern: z.enum(['REGULAR', 'BATCH_I', 'BATCH_II']),
  admission_start_date: isoDate.nullish(),
  admission_end_date: isoDate,
  training_start_date: isoDate,
  training_period_end_date: isoDate,
  expected_exam_period: z.string().trim().max(80).nullish(),
  age_cutoff_date: isoDate.nullish(),
  verification_start_date: isoDate.nullish(),
  prn_cutoff_date: isoDate.nullish(),
  no_transfer_from: isoDate.nullish(),
  source_order_reference: z.string().trim().min(3).max(255),
  status: z.enum(['PLANNED', 'ACTIVE', 'COMPLETED']).optional(),
};
export const intakeBody = z.object(intakeFields);
export const intakeUpdate = z.object(intakeFields).partial().strict().extend({ change_reason: z.string().trim().min(3).max(255).optional() });
const intakeHistoryFields = ['admission_start_date', 'admission_end_date', 'training_start_date', 'training_period_end_date', 'age_cutoff_date', 'verification_start_date', 'prn_cutoff_date', 'no_transfer_from'] as const;
const intakeParams = z.object({ intakeId: id });

// — Reservation percentages of a state and admission year —
const share = z.number().positive().max(100).multipleOf(0.01);
export const reservationRulesBody = z.object({
  state_id: id,
  admission_year: z.number().int().min(2000).max(2100),
  source_reference: z.string().trim().min(3).max(255),
  categories: z.array(z.object({ reservation_category_id: id, percentage: share })).min(1).max(30),
  quotas: z.array(z.object({ horizontal_quota_id: id, percentage: share })).max(30).default([]),
}).strict();
const reservationQuery = z.object({ state_id: id, admission_year: z.coerce.number().int().min(2000).max(2100) });

// — Normative fee caps and confirmed yearly amounts —
const yearlyFields = {
  fee_year: z.number().int().min(2000).max(2100),
  annual_fee: z.number().positive().max(99_999_999.99),
  confirmation_reference: z.string().trim().min(3).max(255),
};
export const normativeYearlyBody = z.object(yearlyFields);
const capFields = {
  state_id: id.nullish(),
  trade_type: z.enum(['ENGINEERING', 'NON_ENGINEERING']),
  base_annual_fee: z.number().positive().max(99_999_999.99),
  escalation_pct: z.number().min(0).max(100).optional(),
  escalation_start_year: z.number().int().min(2000).max(2100).nullish(),
  escalation_method: z.enum(['SIMPLE', 'COMPOUND', 'NOT_SPECIFIED']).optional(),
  effective_from: isoDate,
  effective_to: isoDate.nullish(),
  review_due_year: z.number().int().min(2000).max(2100).nullish(),
  source_order_reference: z.string().trim().min(3).max(255),
};
export const normativeCapBody = z.object(capFields).extend({ yearly: z.array(normativeYearlyBody).max(20).optional() });
export const normativeCapUpdate = z.object(capFields).partial().strict();
const capParams = z.object({ capId: z.coerce.number().int().positive() });
const yearlyParams = z.object({ capId: z.coerce.number().int().positive(), feeYear: z.coerce.number().int().min(2000).max(2100) });

type IntakeDates = {
  admission_start_date: string | null;
  admission_end_date: string;
  training_start_date: string;
  training_period_end_date: string;
  age_cutoff_date: string | null;
  verification_start_date: string | null;
  prn_cutoff_date: string | null;
};

function assertIntakeDates(next: IntakeDates): void {
  if (next.admission_start_date && next.admission_end_date < next.admission_start_date) {
    throw new AppError(422, 'RULE_VIOLATION', 'Admission window must end on or after it starts', { constraint: 'chk_intake_adm_dates' });
  }
  if (next.training_period_end_date < next.training_start_date) {
    throw new AppError(422, 'RULE_VIOLATION', 'Training period must end on or after it starts', { constraint: 'chk_intake_trn_dates' });
  }
  if (next.verification_start_date && next.prn_cutoff_date && next.prn_cutoff_date < next.verification_start_date) {
    throw new AppError(422, 'RULE_VIOLATION', 'PRN cut-off cannot be before verification starts', { constraint: 'chk_intake_verification' });
  }
}

function assertCapDates(next: { escalation_pct: number; escalation_start_year: number | null; effective_from: string; effective_to: string | null }): void {
  if (next.escalation_pct !== 0 && next.escalation_start_year === null) {
    throw new AppError(422, 'RULE_VIOLATION', 'An escalation percentage needs an escalation start year', { constraint: 'chk_nfc_esc' });
  }
  if (next.effective_to && next.effective_to < next.effective_from) {
    throw new AppError(422, 'RULE_VIOLATION', 'Effective end date cannot be before the start date', { constraint: 'chk_nfc_dates' });
  }
}

type SubjectState = { max_marks: number; pass_marks: number };

function assertSubject(next: SubjectState): void {
  if (next.pass_marks > next.max_marks) {
    throw new AppError(422, 'RULE_VIOLATION', 'Pass marks cannot be more than maximum marks', { constraint: 'chk_subject_marks' });
  }
}

type CycleState = {
  eligibility_entry_start: string;
  eligibility_entry_end: string;
  exam_start_date: string | null;
  exam_end_date: string | null;
  min_attendance_pct: number;
  min_makeup_attendance_pct: number | null;
  min_fa_pct: number;
};

/** Date order and threshold rules of a cycle, checked on the cycle as it will be after the change. */
function assertCycle(next: CycleState): void {
  if (next.eligibility_entry_end < next.eligibility_entry_start) {
    throw new AppError(422, 'RULE_VIOLATION', 'The entry window must end on or after it starts', { constraint: 'chk_ec_entry' });
  }
  if (next.exam_start_date && next.exam_end_date && next.exam_end_date < next.exam_start_date) {
    throw new AppError(422, 'RULE_VIOLATION', 'The exam dates are in the wrong order', { constraint: 'chk_ec_exam' });
  }
  if (next.min_makeup_attendance_pct !== null && next.min_makeup_attendance_pct > next.min_attendance_pct) {
    throw new AppError(422, 'RULE_VIOLATION', 'The makeup attendance limit cannot be more than the minimum attendance', { constraint: 'chk_ec_pct' });
  }
  if (next.min_fa_pct > 100) throw new AppError(422, 'RULE_VIOLATION', 'The minimum FA percentage must be 0 to 100', { constraint: 'chk_ec_pct' });
}

/**
 * Global masters are maintained by the platform, not by an organization.
 * Only platform administrators may create or change them; every change is audited.
 */
export function platformMasterRoutes(app: FastifyInstance) {
  // Trades (CTS)
  app.post('/platform/trades', async (request, reply) => {
    requirePlatformAdmin(request);
    const body = tradeBody.parse(request.body);
    const tradeId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(
        await tx
          .insertInto('cts_trades')
          .values({ ...body, min_age_years: body.min_age_years ?? 14, status: body.status ?? 'ACTIVE' })
          .executeTakeFirstOrThrow(),
      );
      await audit(tx, request, { action: 'TRADE_CREATED', entityType: 'cts_trade', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ tradeId });
  });

  app.patch('/platform/trades/:tradeId', async (request) => {
    requirePlatformAdmin(request);
    const { tradeId } = tradeParams.parse(request.params);
    const changes = defined(tradeUpdate.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('cts_trades').selectAll().where('id', '=', tradeId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Trade');
      const nextDuration = changes.duration_months ?? before.duration_months;
      if (nextDuration !== 6) {
        const blockingUnit = await tx
          .selectFrom('trade_units')
          .select(['id', 'sidh_shift_no'])
          .where('cts_trade_id', '=', tradeId)
          .where('sidh_shift_no', 'in', [6, 7, 8])
          .limit(1)
          .executeTakeFirst();
        if (blockingUnit) {
          throw new AppError(422, 'SHIFT_NOT_ALLOWED',
            'This trade still has units on SIDH shift 6, 7 or 8; its duration must stay 6 months',
            { tradeUnitId: Number(blockingUnit.id), sidh_shift_no: blockingUnit.sidh_shift_no, duration_months: nextDuration });
        }
      }
      const { nsqf_level: level, ...others } = changes;
      await tx.updateTable('cts_trades').set({ ...others, ...(level === undefined ? {} : { nsqf_level: level === null ? null : String(level) }) }).where('id', '=', tradeId).execute();
      await audit(tx, request, { action: 'TRADE_UPDATED', entityType: 'cts_trade', entityId: tradeId, oldData: before, newData: changes });
    });
    return { ok: true };
  });

  // Trade subjects
  app.post('/platform/trade-subjects', async (request, reply) => {
    requirePlatformAdmin(request);
    const body = subjectBody.parse(request.body);
    assertSubject(body);
    const trade = await app.db.selectFrom('cts_trades').select('id').where('id', '=', body.cts_trade_id).executeTakeFirst();
    if (!trade) throw new AppError(422, 'UNKNOWN_TRADE', 'Trade not found');
    const subjectId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(
        await tx.insertInto('trade_subjects').values({ ...body, status: body.status ?? 'ACTIVE' }).executeTakeFirstOrThrow(),
      );
      await audit(tx, request, { action: 'TRADE_SUBJECT_CREATED', entityType: 'trade_subject', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ subjectId });
  });

  app.patch('/platform/trade-subjects/:subjectId', async (request) => {
    requirePlatformAdmin(request);
    const { subjectId } = subjectParams.parse(request.params);
    const changes = defined(subjectUpdate.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('trade_subjects').selectAll().where('id', '=', subjectId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Trade subject');
      assertSubject({ max_marks: changes.max_marks ?? before.max_marks, pass_marks: changes.pass_marks ?? before.pass_marks });
      await tx.updateTable('trade_subjects').set(changes).where('id', '=', subjectId).execute();
      await audit(tx, request, { action: 'TRADE_SUBJECT_UPDATED', entityType: 'trade_subject', entityId: subjectId, oldData: before, newData: changes });
    });
    return { ok: true };
  });

  // Academic sessions
  app.post('/platform/academic-sessions', async (request, reply) => {
    requirePlatformAdmin(request);
    const body = sessionBody.parse(request.body);
    const sessionId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(await tx.insertInto('academic_sessions').values(body).executeTakeFirstOrThrow());
      await audit(tx, request, { action: 'ACADEMIC_SESSION_CREATED', entityType: 'academic_session', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ sessionId });
  });

  app.patch('/platform/academic-sessions/:sessionId', async (request) => {
    requirePlatformAdmin(request);
    const { sessionId } = sessionParams.parse(request.params);
    const changes = defined(sessionUpdate.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('academic_sessions').selectAll().where('id', '=', sessionId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Academic session');
      await tx.updateTable('academic_sessions').set(changes).where('id', '=', sessionId).execute();
      await audit(tx, request, { action: 'ACADEMIC_SESSION_UPDATED', entityType: 'academic_session', entityId: sessionId, oldData: before, newData: changes });
    });
    return { ok: true };
  });

  // Exam cycles
  app.post('/platform/exam-cycles', async (request, reply) => {
    requirePlatformAdmin(request);
    const body = cycleBody.parse(request.body);
    const minAttendance = body.min_attendance_pct ?? 80;
    const minFa = body.min_fa_pct ?? 60;
    const makeup = body.min_makeup_attendance_pct ?? null;
    assertCycle({
      eligibility_entry_start: body.eligibility_entry_start,
      eligibility_entry_end: body.eligibility_entry_end,
      exam_start_date: body.exam_start_date ?? null,
      exam_end_date: body.exam_end_date ?? null,
      min_attendance_pct: minAttendance,
      min_makeup_attendance_pct: makeup,
      min_fa_pct: minFa,
    });
    const cycleId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(
        await tx
          .insertInto('exam_cycles')
          .values({
            ...body,
            exam_start_date: body.exam_start_date ?? null,
            exam_end_date: body.exam_end_date ?? null,
            training_pattern: body.training_pattern ?? 'ALL',
            min_attendance_pct: minAttendance,
            min_makeup_attendance_pct: makeup,
            min_fa_pct: minFa,
            cbt_fee_required: Number(body.cbt_fee_required ?? true),
            practical_fee_required: Number(body.practical_fee_required ?? true),
          })
          .executeTakeFirstOrThrow(),
      );
      await audit(tx, request, { action: 'EXAM_CYCLE_CREATED', entityType: 'exam_cycle', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ cycleId });
  });

  app.patch('/platform/exam-cycles/:cycleId', async (request) => {
    requirePlatformAdmin(request);
    const { cycleId } = cycleParams.parse(request.params);
    const changes = defined(cycleUpdate.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('exam_cycles').selectAll().where('id', '=', cycleId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Exam cycle');
      assertCycle({
        eligibility_entry_start: changes.eligibility_entry_start ?? before.eligibility_entry_start,
        eligibility_entry_end: changes.eligibility_entry_end ?? before.eligibility_entry_end,
        exam_start_date: changes.exam_start_date === undefined ? before.exam_start_date : changes.exam_start_date,
        exam_end_date: changes.exam_end_date === undefined ? before.exam_end_date : changes.exam_end_date,
        min_attendance_pct: changes.min_attendance_pct ?? Number(before.min_attendance_pct),
        min_makeup_attendance_pct:
          changes.min_makeup_attendance_pct === undefined
            ? before.min_makeup_attendance_pct === null ? null : Number(before.min_makeup_attendance_pct)
            : changes.min_makeup_attendance_pct,
        min_fa_pct: changes.min_fa_pct ?? Number(before.min_fa_pct),
      });
      const patch = { ...changes };
      if (patch.cbt_fee_required !== undefined) patch.cbt_fee_required = Boolean(patch.cbt_fee_required);
      if (patch.practical_fee_required !== undefined) patch.practical_fee_required = Boolean(patch.practical_fee_required);
      await tx.updateTable('exam_cycles').set(patch as Record<string, unknown>).where('id', '=', cycleId).execute();
      await audit(tx, request, { action: 'EXAM_CYCLE_UPDATED', entityType: 'exam_cycle', entityId: cycleId, oldData: before, newData: changes });
    });
    return { ok: true };
  });

  // — Plans —
  app.get('/platform/plans/manage', async (request) => {
    requirePlatformAdmin(request);
    const plans = await app.db.selectFrom('plans').selectAll().orderBy('price').orderBy('code').execute();
    const features = await app.db.selectFrom('plan_features').selectAll().execute();
    return {
      plans: plans.map((p) => ({ ...p, features: features.filter((f) => f.plan_id === p.id) })),
    };
  });

  app.post('/platform/plans', async (request, reply) => {
    requirePlatformAdmin(request);
    const body = planBody.parse(request.body);
    const { features = [], ...plan } = body;
    const planId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(
        await tx
          .insertInto('plans')
          .values({
            ...plan,
            currency: plan.currency ?? 'INR',
            trial_days: plan.trial_days ?? 0,
            is_public: Number(plan.is_public ?? true),
            status: plan.status ?? 'ACTIVE',
          })
          .executeTakeFirstOrThrow(),
      );
      if (features.length > 0) {
        await tx
          .insertInto('plan_features')
          .values(features.map((f) => ({
            plan_id: newId,
            feature_code: f.feature_code,
            is_enabled: Number(f.is_enabled ?? true),
            limit_value: f.limit_value ?? null,
          })))
          .execute();
      }
      await audit(tx, request, { action: 'PLAN_CREATED', entityType: 'plan', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ planId });
  });

  app.patch('/platform/plans/:planId', async (request) => {
    requirePlatformAdmin(request);
    const { planId } = z.object({ planId: id }).parse(request.params);
    const parsed = planUpdate.parse(request.body);
    const { features, ...changes } = parsed;
    if (Object.keys(parsed).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('plans').selectAll().where('id', '=', planId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Plan');
      const patch: Record<string, unknown> = { ...changes };
      if (patch.is_public !== undefined) patch.is_public = Number(patch.is_public);
      if (Object.keys(patch).length > 0) {
        await tx.updateTable('plans').set(patch as never).where('id', '=', planId).execute();
      }
      if (features !== undefined) {
        await tx.deleteFrom('plan_features').where('plan_id', '=', planId).execute();
        if (features.length > 0) {
          await tx
            .insertInto('plan_features')
            .values(features.map((f) => ({
              plan_id: planId,
              feature_code: f.feature_code,
              is_enabled: Number(f.is_enabled ?? true),
              limit_value: f.limit_value ?? null,
            })))
            .execute();
        }
      }
      await audit(tx, request, { action: 'PLAN_UPDATED', entityType: 'plan', entityId: planId, oldData: before, newData: parsed });
    });
    return { ok: true };
  });

  // — Academic intakes —
  app.post('/platform/intakes', async (request, reply) => {
    requirePlatformAdmin(request);
    const body = intakeBody.parse(request.body);
    assertIntakeDates({
      admission_start_date: body.admission_start_date ?? null,
      admission_end_date: body.admission_end_date,
      training_start_date: body.training_start_date,
      training_period_end_date: body.training_period_end_date,
      age_cutoff_date: body.age_cutoff_date ?? null,
      verification_start_date: body.verification_start_date ?? null,
      prn_cutoff_date: body.prn_cutoff_date ?? null,
    });
    const session = await app.db.selectFrom('academic_sessions').select('id').where('id', '=', body.academic_session_id).executeTakeFirst();
    if (!session) throw new AppError(422, 'UNKNOWN_SESSION', 'Academic session not found');
    const intakeId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(
        await tx
          .insertInto('academic_intakes')
          .values({ ...body, status: body.status ?? 'PLANNED' })
          .executeTakeFirstOrThrow(),
      );
      await audit(tx, request, { action: 'ACADEMIC_INTAKE_CREATED', entityType: 'academic_intake', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ intakeId });
  });

  app.get('/platform/intakes/:intakeId/history', async (request) => {
    requirePlatformAdmin(request);
    const { intakeId } = intakeParams.parse(request.params);
    const intake = await app.db.selectFrom('academic_intakes').select('id').where('id', '=', intakeId).executeTakeFirst();
    if (!intake) throw notFound('Academic intake');
    const history = await app.db
      .selectFrom('academic_intake_date_history')
      .selectAll()
      .where('academic_intake_id', '=', intakeId)
      .orderBy('changed_at', 'desc')
      .orderBy('id', 'desc')
      .execute();
    return { history };
  });

  app.patch('/platform/intakes/:intakeId', async (request) => {
    const admin = requirePlatformAdmin(request);
    const { intakeId } = intakeParams.parse(request.params);
    const parsed = intakeUpdate.parse(request.body);
    const { change_reason: changeReason, ...changes } = parsed;
    if (Object.keys(parsed).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('academic_intakes').selectAll().where('id', '=', intakeId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Academic intake');
      if (changes.academic_session_id !== undefined) {
        const session = await tx.selectFrom('academic_sessions').select('id').where('id', '=', changes.academic_session_id).executeTakeFirst();
        if (!session) throw new AppError(422, 'UNKNOWN_SESSION', 'Academic session not found');
      }
      const next = {
        admission_start_date: changes.admission_start_date === undefined ? before.admission_start_date : changes.admission_start_date,
        admission_end_date: changes.admission_end_date ?? before.admission_end_date,
        training_start_date: changes.training_start_date ?? before.training_start_date,
        training_period_end_date: changes.training_period_end_date ?? before.training_period_end_date,
        age_cutoff_date: changes.age_cutoff_date === undefined ? before.age_cutoff_date : changes.age_cutoff_date,
        verification_start_date: changes.verification_start_date === undefined ? before.verification_start_date : changes.verification_start_date,
        prn_cutoff_date: changes.prn_cutoff_date === undefined ? before.prn_cutoff_date : changes.prn_cutoff_date,
      };
      assertIntakeDates(next);
      const changedDates = intakeHistoryFields.filter(
        (f) => changes[f] !== undefined && (changes[f] as string | null) !== before[f],
      );
      const sourceReference = changes.source_order_reference ?? before.source_order_reference;
      if (changedDates.length > 0 && !changeReason) {
        throw new AppError(422, 'CHANGE_REASON_REQUIRED', 'A change reason is required when an intake date changes', { fields: changedDates });
      }
      await tx.updateTable('academic_intakes').set(changes).where('id', '=', intakeId).execute();
      for (const field of changedDates) {
        await tx
          .insertInto('academic_intake_date_history')
          .values({
            academic_intake_id: intakeId,
            field_name: field,
            old_value: before[field],
            new_value: (changes[field] as string | null) ?? null,
            source_order_reference: sourceReference,
            change_reason: changeReason!,
            changed_by: admin.id,
          })
          .execute();
      }
      await audit(tx, request, { action: 'ACADEMIC_INTAKE_UPDATED', entityType: 'academic_intake', entityId: intakeId, oldData: before, newData: parsed });
    });
    return { ok: true };
  });

  // — Reservation percentages —
  app.get('/platform/reservation-rules', async (request) => {
    requirePlatformAdmin(request);
    const query = reservationQuery.parse(request.query);
    const [categories, quotas, rules] = await Promise.all([
      app.db.selectFrom('reservation_categories').select(['id', 'code', 'name']).where((eb) => eb.or([eb('state_id', 'is', null), eb('state_id', '=', query.state_id)])).orderBy('id').execute(),
      app.db.selectFrom('horizontal_quotas').select(['id', 'code', 'name']).where((eb) => eb.or([eb('state_id', 'is', null), eb('state_id', '=', query.state_id)])).orderBy('id').execute(),
      app.db.selectFrom('state_reservation_rules').select(['reservation_category_id', 'horizontal_quota_id', 'percentage', 'source_reference']).where('state_id', '=', query.state_id).where('admission_year', '=', query.admission_year).execute(),
    ]);
    return {
      source_reference: rules[0]?.source_reference ?? null,
      categories: categories.map((c) => ({ ...c, percentage: rules.find((r) => r.reservation_category_id === c.id)?.percentage ?? null })),
      quotas: quotas.map((q) => ({ ...q, percentage: rules.find((r) => r.horizontal_quota_id === q.id)?.percentage ?? null })),
    };
  });

  /** Replace the percentages of one state and year. The categories share all seats, so they add up to 100. */
  app.put('/platform/reservation-rules', async (request) => {
    requirePlatformAdmin(request);
    const body = reservationRulesBody.parse(request.body);
    const total = body.categories.reduce((n, c) => n + Math.round(c.percentage * 100), 0);
    if (total !== 10_000) throw new AppError(422, 'RESERVATION_TOTAL', 'The percentages of the categories must add up to 100', { total: total / 100 });
    const categoryIds = [...new Set(body.categories.map((c) => c.reservation_category_id))];
    const quotaIds = [...new Set(body.quotas.map((q) => q.horizontal_quota_id))];
    if (categoryIds.length !== body.categories.length || quotaIds.length !== body.quotas.length) throw new AppError(422, 'DUPLICATE_CATEGORY', 'Each category and quota can appear only once');
    const known = async (table: 'reservation_categories' | 'horizontal_quotas', ids: number[]) =>
      ids.length === 0 || (await app.db.selectFrom(table).select('id').where('id', 'in', ids).where((eb) => eb.or([eb('state_id', 'is', null), eb('state_id', '=', body.state_id)])).execute()).length === ids.length;
    if (!(await known('reservation_categories', categoryIds))) throw new AppError(422, 'UNKNOWN_CATEGORY', 'Reservation category not found');
    if (!(await known('horizontal_quotas', quotaIds))) throw new AppError(422, 'UNKNOWN_CATEGORY', 'Reservation category not found');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('state_reservation_rules').select(['reservation_category_id', 'horizontal_quota_id', 'percentage', 'source_reference']).where('state_id', '=', body.state_id).where('admission_year', '=', body.admission_year).forUpdate().execute();
      await tx.deleteFrom('state_reservation_rules').where('state_id', '=', body.state_id).where('admission_year', '=', body.admission_year).execute();
      const base = { state_id: body.state_id, admission_year: body.admission_year, source_reference: body.source_reference };
      await tx.insertInto('state_reservation_rules').values([
        ...body.categories.map((c) => ({ ...base, reservation_category_id: c.reservation_category_id, horizontal_quota_id: null, percentage: c.percentage.toFixed(2) })),
        ...body.quotas.map((q) => ({ ...base, reservation_category_id: null, horizontal_quota_id: q.horizontal_quota_id, percentage: q.percentage.toFixed(2) })),
      ]).execute();
      await audit(tx, request, { action: 'RESERVATION_RULES_SAVED', entityType: 'state_reservation_rules', entityId: body.state_id, oldData: before, newData: body });
    });
    return { ok: true };
  });

  // — Normative fee caps and confirmed yearly amounts —
  app.get('/platform/normative-fees', async (request) => {
    requirePlatformAdmin(request);
    const caps = await app.db.selectFrom('normative_fee_caps').selectAll().orderBy('effective_from', 'desc').orderBy('trade_type').execute();
    const yearly = await app.db.selectFrom('normative_fee_yearly').selectAll().orderBy('fee_year').execute();
    return { caps: caps.map((c) => ({ ...c, yearly: yearly.filter((y) => y.normative_fee_cap_id === c.id) })) };
  });

  app.post('/platform/normative-fees', async (request, reply) => {
    requirePlatformAdmin(request);
    const body = normativeCapBody.parse(request.body);
    const { yearly = [], ...cap } = body;
    assertCapDates({
      escalation_pct: cap.escalation_pct ?? 0,
      escalation_start_year: cap.escalation_start_year ?? null,
      effective_from: cap.effective_from,
      effective_to: cap.effective_to ?? null,
    });
    if (cap.state_id) {
      const state = await app.db.selectFrom('states').select('id').where('id', '=', cap.state_id).executeTakeFirst();
      if (!state) throw new AppError(422, 'UNKNOWN_STATE', 'State not found');
    }
    if (new Set(yearly.map((y) => y.fee_year)).size !== yearly.length) {
      throw new AppError(422, 'DUPLICATE_FEE_YEAR', 'Each fee year can appear only once');
    }
    const capId = await inTransaction(app.db, async (tx) => {
      const { base_annual_fee, escalation_pct, ...restCap } = cap;
      const newId = insertedId(
        await tx
          .insertInto('normative_fee_caps')
          .values({
            ...restCap,
            base_annual_fee: base_annual_fee.toFixed(2),
            escalation_pct: (escalation_pct ?? 0).toFixed(2),
            escalation_method: cap.escalation_method ?? 'NOT_SPECIFIED',
          })
          .executeTakeFirstOrThrow(),
      );
      if (yearly.length > 0) {
        await tx
          .insertInto('normative_fee_yearly')
          .values(yearly.map((y) => ({
            normative_fee_cap_id: newId,
            fee_year: y.fee_year,
            annual_fee: y.annual_fee.toFixed(2),
            confirmation_reference: y.confirmation_reference,
          })))
          .execute();
      }
      await audit(tx, request, { action: 'NORMATIVE_FEE_CAP_CREATED', entityType: 'normative_fee_cap', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ capId });
  });

  app.patch('/platform/normative-fees/:capId', async (request) => {
    requirePlatformAdmin(request);
    const { capId } = capParams.parse(request.params);
    const changes = defined(normativeCapUpdate.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('normative_fee_caps').selectAll().where('id', '=', capId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Normative fee cap');
      assertCapDates({
        escalation_pct: changes.escalation_pct ?? Number(before.escalation_pct),
        escalation_start_year: changes.escalation_start_year === undefined ? before.escalation_start_year : changes.escalation_start_year,
        effective_from: changes.effective_from ?? before.effective_from,
        effective_to: changes.effective_to === undefined ? before.effective_to : changes.effective_to,
      });
      const patch: Record<string, unknown> = { ...changes };
      if (changes.base_annual_fee !== undefined) patch.base_annual_fee = changes.base_annual_fee.toFixed(2);
      if (changes.escalation_pct !== undefined) patch.escalation_pct = changes.escalation_pct.toFixed(2);
      await tx.updateTable('normative_fee_caps').set(patch).where('id', '=', capId).execute();
      await audit(tx, request, { action: 'NORMATIVE_FEE_CAP_UPDATED', entityType: 'normative_fee_cap', entityId: capId, oldData: before, newData: changes });
    });
    return { ok: true };
  });

  app.put('/platform/normative-fees/:capId/yearly/:feeYear', async (request) => {
    requirePlatformAdmin(request);
    const { capId, feeYear } = yearlyParams.parse(request.params);
    const body = normativeYearlyBody.parse(request.body);
    if (body.fee_year !== feeYear) throw new AppError(422, 'FEE_YEAR_MISMATCH', 'fee_year in the body must match the URL');
    await inTransaction(app.db, async (tx) => {
      const cap = await tx.selectFrom('normative_fee_caps').select('id').where('id', '=', capId).forUpdate().executeTakeFirst();
      if (!cap) throw notFound('Normative fee cap');
      const before = await tx
        .selectFrom('normative_fee_yearly')
        .selectAll()
        .where('normative_fee_cap_id', '=', capId)
        .where('fee_year', '=', feeYear)
        .executeTakeFirst();
      await tx
        .insertInto('normative_fee_yearly')
        .values({
          normative_fee_cap_id: capId,
          fee_year: body.fee_year,
          annual_fee: body.annual_fee.toFixed(2),
          confirmation_reference: body.confirmation_reference,
        })
        .onDuplicateKeyUpdate({ annual_fee: body.annual_fee.toFixed(2), confirmation_reference: body.confirmation_reference })
        .execute();
      await audit(tx, request, {
        action: before ? 'NORMATIVE_FEE_YEARLY_UPDATED' : 'NORMATIVE_FEE_YEARLY_CONFIRMED',
        entityType: 'normative_fee_yearly',
        entityId: capId,
        oldData: before ?? null,
        newData: { fee_year: feeYear, annual_fee: body.annual_fee.toFixed(2), confirmation_reference: body.confirmation_reference },
      });
    });
    return { ok: true };
  });
}
