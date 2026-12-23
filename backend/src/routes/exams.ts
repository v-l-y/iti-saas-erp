import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import type { Config } from '../config.js';
import { indianDate } from '../dates.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { loadCourseYear, type CourseYear } from '../services/course-years.js';
import { computeEligibility, examFeesPaid, loadExamCycle, type EligibilityInput, type EligibilityRow } from '../services/eligibility.js';
import { centsToMoney } from '../services/fees.js';
import { signedFileUrl, storeUpload, uploadBodyLimit } from '../services/files.js';
import { amountNumber, getInstitute } from './fees-shared.js';
import { id, instParams, isoDate } from './params.js';

const reason = z.string().trim().min(2).max(255);
const hours = z.number().int().min(0).max(9999).nullish();

export const examFeeBody = z.object({
  exam_cycle_id: id,
  fee_type: z.enum(['CBT', 'PRACTICAL']),
  payer_type: z.enum(['ITI', 'TRAINEE']).optional(),
  payment_channel: z.enum(['SIDH_ONLINE', 'NIMI_BULK_DEPOSIT']).optional(),
  sidh_transaction_ref: z.string().trim().min(2).max(100),
  paid_on: isoDate,
  items: z.array(z.object({ enrollment_id: id, amount: amountNumber })).min(1).max(500),
  proof: z.object({ original_name: z.string().trim().min(1).max(255), content_base64: z.string().min(1) }).nullish(),
});
export const examFeeCancelBody = z.object({ reason });
export const finaliseBody = z.object({
  exam_cycle_id: id,
  course_year_id: id,
  trainees: z.array(z.object({ enrollment_id: id, learning_hours: hours, ojt_hours: hours, declare_eligible: z.boolean().optional() })).min(1).max(200),
});
export const uploadedBody = z.object({ exam_cycle_id: id, course_year_id: id, enrollment_ids: z.array(id).min(1).max(200) });
export const hallTicketBody = z.object({ hall_ticket_number: z.string().trim().min(1).max(60).nullable() });
export const reopenBody = z.object({ reason });

const classQuery = z.object({ exam_cycle_id: id, course_year_id: id });
const paymentParams = instParams.extend({ paymentId: id });
const eligibilityParams = instParams.extend({ eligibilityId: id });

async function savedRows(db: Database | Tx, instId: number, cycleId: number, year: CourseYear, lock = false) {
  let q = db
    .selectFrom('exam_eligibility as x')
    .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'x.enrollment_id').onRef('e.institute_id', '=', 'x.institute_id'))
    .selectAll('x')
    .where('x.institute_id', '=', instId)
    .where('x.exam_cycle_id', '=', cycleId)
    .where('x.course_year', '=', year.courseYear)
    .where('e.batch_id', '=', year.batchId);
  if (lock) q = q.forUpdate();
  return new Map((await q.execute()).map((r) => [Number(r.enrollment_id), r]));
}
type SavedRow = Awaited<ReturnType<typeof savedRows>> extends Map<number, infer R> ? R : never;

const savedInput = (row: SavedRow | undefined): EligibilityInput => ({ learningHours: row?.learning_hours ?? null, ojtHours: row?.ojt_hours ?? null, declared: row?.declared_at != null });
// mysql2 returns JSON columns already parsed.
const reasonsOf = (row: SavedRow): string[] => (typeof row.not_eligible_reasons === 'string' ? (JSON.parse(row.not_eligible_reasons) as string[]) : (row.not_eligible_reasons as unknown as string[] | null) ?? []);

/**
 * Whether the result no longer follows from the records. A percentage of attendance that moved with the
 * next days of training is not a change: the entry window on SIDH closes before the training ends.
 */
function isOutdated(saved: SavedRow, now: EligibilityRow): boolean {
  return saved.computed_status !== now.status
    || Number(saved.fa_marks) !== now.fa_marks || Number(saved.fa_max_marks) !== now.fa_max_marks
    || JSON.stringify(reasonsOf(saved)) !== JSON.stringify(now.reasons);
}

export function registerExamRoutes(app: FastifyInstance, config: Config): void {
  // ================= Exam fee =================
  app.get('/orgs/:orgId/institutes/:instId/exams/fees', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.view');
    const { exam_cycle_id } = z.object({ exam_cycle_id: id }).parse(request.query);
    const payments = await app.db
      .selectFrom('exam_fee_payments as p')
      .innerJoin('users as u', 'u.id', 'p.paid_by')
      .select(['p.id', 'p.fee_type', 'p.payer_type', 'p.payment_channel', 'p.sidh_transaction_ref', 'p.total_amount', 'p.paid_on', 'p.receipt_file_id', 'u.name as entered_by_name'])
      .where('p.organization_id', '=', orgId)
      .where('p.institute_id', '=', instId)
      .where('p.exam_cycle_id', '=', exam_cycle_id)
      .orderBy('p.id', 'desc')
      .execute();
    const items = payments.length === 0 ? [] : await app.db
      .selectFrom('exam_fee_payment_items as i')
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'i.enrollment_id').onRef('e.institute_id', '=', 'i.institute_id'))
      .innerJoin('students as s', 's.id', 'e.student_id')
      .select(['i.exam_fee_payment_id', 'i.enrollment_id', 'i.amount', 's.student_code', 's.full_name as student_name'])
      .where('i.institute_id', '=', instId)
      .where('i.exam_fee_payment_id', 'in', payments.map((p) => p.id))
      .orderBy('s.full_name')
      .execute();
    return {
      payments: payments.map(({ receipt_file_id, ...p }) => ({
        ...p, has_proof: receipt_file_id !== null,
        items: items.filter((i) => Number(i.exam_fee_payment_id) === Number(p.id)).map(({ exam_fee_payment_id: _, ...i }) => i),
      })),
    };
  });

  app.post('/orgs/:orgId/institutes/:instId/exams/fees', { bodyLimit: uploadBodyLimit(config) }, async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'exam.manage');
    const body = examFeeBody.parse(request.body);
    const channel = body.payment_channel ?? 'SIDH_ONLINE';
    if (body.paid_on > indianDate()) throw new AppError(422, 'PAYMENT_DATE_IN_FUTURE', 'The payment date cannot be in the future');
    if (channel === 'NIMI_BULK_DEPOSIT') {
      const inst = await getInstitute(app.db, orgId, instId);
      if (inst.ownership !== 'GOVT') throw new AppError(422, 'NIMI_DEPOSIT_GOVT_ONLY', 'Only Government ITIs may deposit the exam fee in the NIMI account');
      if (!body.proof) throw new AppError(422, 'PROOF_REQUIRED', 'Attach the proof of the NIMI deposit', { constraint: 'chk_efp_proof' });
    }
    const ids = body.items.map((i) => i.enrollment_id);
    if (new Set(ids).size !== ids.length) throw new AppError(422, 'DUPLICATE_TRAINEE', 'A trainee is listed twice');
    const { rules } = await loadExamCycle(app.db, body.exam_cycle_id);
    // A State may take no fee for the practical; SIDH still wants it marked as paid.
    if (body.fee_type === 'CBT' && body.items.some((i) => i.amount === 0)) throw new AppError(422, 'EXAM_FEE_TOO_LOW', 'The amount is less than the fee of this exam cycle');
    const feePaise = body.fee_type === 'CBT' ? Math.round((rules.cbtFee ?? 0) * 100) : 0;
    const paise = (amount: number) => Math.round(amount * 100);
    const low = body.items.find((i) => paise(i.amount) < feePaise);
    if (low) throw new AppError(422, 'EXAM_FEE_TOO_LOW', 'The amount is less than the fee of this exam cycle', { enrollment_id: low.enrollment_id, cbt_fee_per_trainee: rules.cbtFee });

    const file = body.proof ? await storeUpload(config, `${orgId}/exam-fees`, body.proof.original_name, body.proof.content_base64) : null;
    const paymentId = await inTransaction(app.db, async (tx) => {
      // Locking the trainees keeps two people from entering the same fee at once.
      const found = await tx.selectFrom('enrollments').select(['id', 'status']).where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', 'in', ids).orderBy('id').forUpdate().execute();
      const unknown = ids.find((e) => !found.some((f) => Number(f.id) === e && ['PROVISIONAL', 'ACTIVE', 'COMPLETED'].includes(f.status)));
      if (unknown !== undefined) throw new AppError(422, 'UNKNOWN_TRAINEE', 'This trainee is not in training at this institute', { enrollment_id: unknown });
      const paid = await examFeesPaid(tx, instId, body.exam_cycle_id, ids);
      const already = ids.find((e) => paid(e, body.fee_type) !== null);
      if (already !== undefined) throw new AppError(422, 'EXAM_FEE_ALREADY_PAID', 'This fee is already recorded for the trainee in this exam cycle', { enrollment_id: already });
      const fileId = file ? insertedId(await tx.insertInto('files').values({ organization_id: orgId, institute_id: instId, ...file, uploaded_by: user.id }).executeTakeFirstOrThrow()) : null;
      const newId = insertedId(await tx.insertInto('exam_fee_payments').values({
        organization_id: orgId, institute_id: instId, exam_cycle_id: body.exam_cycle_id, fee_type: body.fee_type, payer_type: body.payer_type ?? 'ITI', payment_channel: channel,
        sidh_transaction_ref: body.sidh_transaction_ref, total_amount: centsToMoney(body.items.reduce((sum, i) => sum + paise(i.amount), 0)), paid_on: body.paid_on, paid_by: user.id, receipt_file_id: fileId,
      }).executeTakeFirstOrThrow());
      await tx.insertInto('exam_fee_payment_items').values(body.items.map((i) => ({ institute_id: instId, exam_fee_payment_id: newId, enrollment_id: i.enrollment_id, amount: String(i.amount) }))).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'EXAM_FEE_RECORDED', entityType: 'exam_fee_payment', entityId: newId, newData: { ...body, proof: undefined, fileId } });
      return newId;
    });
    return reply.status(201).send({ paymentId });
  });

  app.get('/orgs/:orgId/institutes/:instId/exams/fees/:paymentId/proof', async (request) => {
    const { orgId, instId, paymentId } = paymentParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.view');
    const payment = await app.db.selectFrom('exam_fee_payments').select('receipt_file_id').where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', paymentId).executeTakeFirst();
    if (!payment?.receipt_file_id) throw notFound('Proof');
    return signedFileUrl(Number(payment.receipt_file_id), config);
  });

  /** Remove a wrong entry. The audit log keeps it with the reason; this is a record of a payment made on SIDH, not the payment. */
  app.post('/orgs/:orgId/institutes/:instId/exams/fees/:paymentId/cancel', async (request) => {
    const { orgId, instId, paymentId } = paymentParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.manage');
    const body = examFeeCancelBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const payment = await tx.selectFrom('exam_fee_payments').selectAll().where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', paymentId).forUpdate().executeTakeFirst();
      if (!payment) throw notFound('Exam fee payment');
      const items = await tx.selectFrom('exam_fee_payment_items').select(['enrollment_id', 'amount']).where('institute_id', '=', instId).where('exam_fee_payment_id', '=', paymentId).execute();
      const uploaded = await tx.selectFrom('exam_eligibility').select('enrollment_id').where('institute_id', '=', instId).where('exam_cycle_id', '=', payment.exam_cycle_id).where('enrollment_id', 'in', items.map((i) => i.enrollment_id)).where('sidh_uploaded_at', 'is not', null).limit(1).executeTakeFirst();
      if (uploaded) throw new AppError(422, 'ELIGIBILITY_UPLOADED', 'The eligibility of a trainee is already uploaded to SIDH; reopen it first', { enrollment_id: Number(uploaded.enrollment_id) });
      await tx.deleteFrom('exam_fee_payment_items').where('institute_id', '=', instId).where('exam_fee_payment_id', '=', paymentId).execute();
      await tx.deleteFrom('exam_fee_payments').where('institute_id', '=', instId).where('id', '=', paymentId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'EXAM_FEE_CANCELLED', entityType: 'exam_fee_payment', entityId: paymentId, oldData: { ...payment, items }, newData: body });
    });
    return { ok: true };
  });

  // ================= Eligibility =================
  app.get('/orgs/:orgId/institutes/:instId/exams/eligibility', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.view');
    const query = classQuery.parse(request.query);
    const year = await loadCourseYear(app.db, orgId, instId, query.course_year_id);
    const saved = await savedRows(app.db, instId, query.exam_cycle_id, year);
    const { rules, schemeMax, rows } = await computeEligibility(app.db, instId, year, query.exam_cycle_id, (e) => savedInput(saved.get(e)));
    return {
      rules: {
        min_attendance_pct: rules.minAttendancePct, min_makeup_attendance_pct: rules.minMakeupPct, min_fa_pct: rules.minFaPct, fa_max_marks: schemeMax,
        cbt_fee_required: rules.cbtFeeRequired, cbt_fee_per_trainee: rules.cbtFee, practical_fee_required: rules.practicalFeeRequired, min_learning_hours: rules.minLearningHours, min_ojt_hours: rules.minOjtHours,
      },
      trainees: rows.map((row) => {
        const s = saved.get(row.enrollment_id);
        return {
          ...row,
          saved: s ? {
            id: Number(s.id), status: s.computed_status, reasons: reasonsOf(s), attendance_pct: Number(s.attendance_pct), fa_pct: Number(s.fa_pct), finalised_at: s.finalised_at, declared_at: s.declared_at,
            sidh_uploaded_at: s.sidh_uploaded_at, hall_ticket_number: s.hall_ticket_number, outdated: s.sidh_uploaded_at === null && isOutdated(s, row),
          } : null,
        };
      }),
    };
  });

  /** Save the result of the trainees listed. The Principal's declaration for makeup cases is part of it. */
  app.post('/orgs/:orgId/institutes/:instId/exams/eligibility/finalise', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'exam.manage');
    const body = finaliseBody.parse(request.body);
    const wanted = new Map(body.trainees.map((t) => [t.enrollment_id, t]));
    if (wanted.size !== body.trainees.length) throw new AppError(422, 'DUPLICATE_TRAINEE', 'A trainee is listed twice');
    return inTransaction(app.db, async (tx) => {
      const year = await loadCourseYear(tx, orgId, instId, body.course_year_id, true);
      const saved = await savedRows(tx, instId, body.exam_cycle_id, year, true);
      const { rows } = await computeEligibility(tx, instId, year, body.exam_cycle_id, (e) => {
        const old = savedInput(saved.get(e));
        const t = wanted.get(e);
        return {
          learningHours: t?.learning_hours === undefined ? old.learningHours : t.learning_hours,
          ojtHours: t?.ojt_hours === undefined ? old.ojtHours : t.ojt_hours,
          declared: t?.declare_eligible ?? old.declared,
        };
      });
      const byId = new Map(rows.map((r) => [r.enrollment_id, r]));
      const results = [];
      for (const enrollmentId of wanted.keys()) {
        const row = byId.get(enrollmentId);
        if (!row) throw new AppError(422, 'UNKNOWN_TRAINEE', 'This trainee is not in this batch course year', { enrollment_id: enrollmentId });
        const old = saved.get(enrollmentId);
        if (old?.sidh_uploaded_at) throw new AppError(422, 'ELIGIBILITY_UPLOADED', 'The eligibility of a trainee is already uploaded to SIDH; reopen it first', { enrollment_id: enrollmentId });
        // A declaration is kept only where the makeup needs it, with the person who first made it.
        const declared = row.status === 'ELIGIBLE_WITH_MAKEUP' || (row.needs_declaration && (wanted.get(enrollmentId)!.declare_eligible ?? old?.declared_at != null));
        const values = {
          working_days: row.working_days, present_days: String(row.present_days), makeup_days: String(row.makeup_days), attendance_pct: String(row.attendance_pct_with_makeup),
          fa_marks: String(row.fa_marks), fa_max_marks: String(row.fa_max_marks), fa_pct: String(row.fa_pct), learning_hours: row.learning_hours, ojt_hours: row.ojt_hours,
          cbt_fee_paid: row.cbt_fee_paid ? 1 : 0, practical_fee_paid: row.practical_fee_paid ? 1 : 0, computed_status: row.status, not_eligible_reasons: row.reasons.length > 0 ? JSON.stringify(row.reasons) : null,
          declared_eligible_by: declared ? old?.declared_eligible_by ?? user.id : null, declared_at: declared ? old?.declared_at ?? sql<Date>`UTC_TIMESTAMP()` : null, finalised_at: sql<Date>`UTC_TIMESTAMP()`,
        };
        if (old) await tx.updateTable('exam_eligibility').set(values).where('id', '=', old.id).execute();
        else await tx.insertInto('exam_eligibility').values({ organization_id: orgId, institute_id: instId, enrollment_id: enrollmentId, exam_cycle_id: body.exam_cycle_id, course_year: year.courseYear, ...values }).execute();
        results.push({ enrollment_id: enrollmentId, status: row.status, reasons: row.reasons });
      }
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'EXAM_ELIGIBILITY_FINALISED', entityType: 'batch_course_year', entityId: year.id, newData: { ...body, results } });
      return { ok: true, results };
    });
  });

  /** The figures are now on SIDH: keep them, and lock the formative marks they came from. */
  app.post('/orgs/:orgId/institutes/:instId/exams/eligibility/uploaded', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.manage');
    const body = uploadedBody.parse(request.body);
    const ids = [...new Set(body.enrollment_ids)];
    await inTransaction(app.db, async (tx) => {
      const year = await loadCourseYear(tx, orgId, instId, body.course_year_id, true);
      const saved = await savedRows(tx, instId, body.exam_cycle_id, year, true);
      const { rows } = await computeEligibility(tx, instId, year, body.exam_cycle_id, (e) => savedInput(saved.get(e)));
      for (const enrollmentId of ids) {
        const row = saved.get(enrollmentId);
        if (!row) throw new AppError(422, 'ELIGIBILITY_NOT_FINALISED', 'Finalise the eligibility of this trainee first', { enrollment_id: enrollmentId });
        if (row.sidh_uploaded_at) throw new AppError(422, 'ELIGIBILITY_UPLOADED', 'The eligibility of a trainee is already uploaded to SIDH; reopen it first', { enrollment_id: enrollmentId });
        const now = rows.find((r) => r.enrollment_id === enrollmentId);
        if (!now || isOutdated(row, now)) throw new AppError(422, 'ELIGIBILITY_OUTDATED', 'The records of this trainee changed after finalising; finalise again', { enrollment_id: enrollmentId });
      }
      await tx.updateTable('exam_eligibility').set({ sidh_uploaded_at: sql<Date>`UTC_TIMESTAMP()` }).where('id', 'in', ids.map((e) => saved.get(e)!.id)).execute();
      await tx.updateTable('formative_assessment_marks').set({ locked_at: sql<Date>`UTC_TIMESTAMP()` }).where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('enrollment_id', 'in', ids).where('locked_at', 'is', null).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'EXAM_ELIGIBILITY_UPLOADED', entityType: 'batch_course_year', entityId: year.id, newData: body });
    });
    return { ok: true, uploaded: ids.length };
  });

  app.patch('/orgs/:orgId/institutes/:instId/exams/eligibility/:eligibilityId', async (request) => {
    const { orgId, instId, eligibilityId } = eligibilityParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.manage');
    const body = hallTicketBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const row = await tx.selectFrom('exam_eligibility').selectAll().where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', eligibilityId).forUpdate().executeTakeFirst();
      if (!row) throw notFound('Eligibility');
      if (body.hall_ticket_number !== null && (row.computed_status === 'NOT_ELIGIBLE' || !row.sidh_uploaded_at)) {
        throw new AppError(422, 'HALL_TICKET_NOT_ALLOWED', 'A hall ticket is only for an eligible trainee whose eligibility is uploaded to SIDH');
      }
      await tx.updateTable('exam_eligibility').set(body).where('id', '=', eligibilityId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'HALL_TICKET_SAVED', entityType: 'exam_eligibility', entityId: eligibilityId, oldData: { hall_ticket_number: row.hall_ticket_number }, newData: body });
    });
    return { ok: true };
  });

  /** Undo "uploaded" after a mistake or a correction allowed on SIDH. */
  app.post('/orgs/:orgId/institutes/:instId/exams/eligibility/:eligibilityId/reopen', async (request) => {
    const { orgId, instId, eligibilityId } = eligibilityParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.manage');
    const body = reopenBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const row = await tx.selectFrom('exam_eligibility').selectAll().where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', eligibilityId).forUpdate().executeTakeFirst();
      if (!row) throw notFound('Eligibility');
      if (!row.sidh_uploaded_at) throw new AppError(422, 'INVALID_STATUS', 'This eligibility is not uploaded to SIDH');
      if (row.hall_ticket_number) throw new AppError(422, 'HALL_TICKET_ISSUED', 'Remove the hall ticket number first');
      const attempt = await tx.selectFrom('exam_attempts').select('id').where('institute_id', '=', instId).where('enrollment_id', '=', row.enrollment_id).where('exam_cycle_id', '=', row.exam_cycle_id).where('course_year', '=', row.course_year).executeTakeFirst();
      if (attempt) throw new AppError(422, 'RESULT_EXISTS', 'Exam marks of this trainee are already entered for this exam cycle');
      await tx.updateTable('exam_eligibility').set({ sidh_uploaded_at: null }).where('id', '=', eligibilityId).execute();
      // The marks stay locked while another exam cycle of the same year still relies on them.
      const other = await tx.selectFrom('exam_eligibility').select('id').where('institute_id', '=', instId).where('enrollment_id', '=', row.enrollment_id).where('course_year', '=', row.course_year).where('sidh_uploaded_at', 'is not', null).limit(1).executeTakeFirst();
      if (!other) {
        const year = await tx.selectFrom('enrollments as e').innerJoin('batch_course_years as y', (j) => j.onRef('y.batch_id', '=', 'e.batch_id').onRef('y.institute_id', '=', 'e.institute_id')).select('y.id').where('e.institute_id', '=', instId).where('e.id', '=', row.enrollment_id).where('y.course_year', '=', row.course_year).executeTakeFirstOrThrow();
        await tx.updateTable('formative_assessment_marks').set({ locked_at: null }).where('institute_id', '=', instId).where('enrollment_id', '=', row.enrollment_id).where('batch_course_year_id', '=', year.id).execute();
      }
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'EXAM_ELIGIBILITY_REOPENED', entityType: 'exam_eligibility', entityId: eligibilityId, oldData: { sidh_uploaded_at: row.sidh_uploaded_at }, newData: body });
    });
    return { ok: true };
  });
}
