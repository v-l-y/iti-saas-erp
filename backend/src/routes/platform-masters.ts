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
  min_age_years: z.number().int().min(14).max(40).optional(),
  curriculum_version: z.string().trim().max(30).nullish(),
  nsqf_level: z.number().int().min(1).max(8).nullish(),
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
      await tx.updateTable('cts_trades').set(changes).where('id', '=', tradeId).execute();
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
}
