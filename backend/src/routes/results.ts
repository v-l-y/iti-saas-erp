import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import type { Config } from '../config.js';
import { indianDate } from '../dates.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { assertKnownTrainees, courseYearTrainees, loadCourseYear, type CourseYear } from '../services/course-years.js';
import { loadExamCycle } from '../services/eligibility.js';
import { addMonths, attemptsOf, batchTrade, newAttemptProblem, ojtGrade, promotedWithBack, recomputeResults, sessionOfExam, standingOf, trainingChains, trainingEnd, yearSubjects, type SavedAttempt, type Subject } from '../services/results.js';
import { id, instParams, isoDate } from './params.js';

const reason = z.string().trim().min(2).max(255);
const marks = z.number().min(0).max(9999).multipleOf(0.01).nullable();

export const resultsBody = z.object({
  exam_cycle_id: id,
  course_year_id: id,
  /** Leave out to save marks as a draft; with it the result is declared and the marks are fixed. */
  result_declared_on: isoDate.nullish(),
  source_reference: z.string().trim().min(2).max(255).nullish(),
  /** Where the class sat the exam; left out = unchanged. */
  cbt_centre_name: z.string().trim().max(200).nullish(),
  practical_centre_name: z.string().trim().max(200).nullish(),
  trainees: z.array(z.object({
    enrollment_id: id,
    exam_roll_number: z.string().trim().max(40).nullish(),
    withheld: z.boolean().optional(),
    without_eligibility_reason: z.string().trim().min(5).max(200).optional(),
    marks: z.array(z.object({ trade_subject_id: id, marks_obtained: marks, is_absent: z.boolean().optional() })).max(30),
  })).min(1).max(200),
});
export const attemptRemoveBody = z.object({ reason });
export const correctionBody = z.object({ trade_subject_id: id, marks_obtained: marks, is_absent: z.boolean().optional(), reason, order_reference: z.string().trim().min(2).max(255) });

const classQuery = z.object({ exam_cycle_id: id, course_year_id: id });
const attemptParams = instParams.extend({ attemptId: id });

const SITS_EXAM = new Set(['PROVISIONAL', 'ACTIVE', 'COMPLETED']);

/** Eligibility of the class uploaded to SIDH for this exam cycle, by trainee. */
async function uploadedEligibility(db: Database | Tx, instId: number, cycleId: number, courseYear: number, enrollmentIds: number[]) {
  if (enrollmentIds.length === 0) return new Map<number, { hallTicket: string | null; faMarks: number; faMax: number }>();
  const rows = await db
    .selectFrom('exam_eligibility')
    .select(['enrollment_id', 'hall_ticket_number', 'fa_marks', 'fa_max_marks'])
    .where('institute_id', '=', instId)
    .where('exam_cycle_id', '=', cycleId)
    .where('course_year', '=', courseYear)
    .where('enrollment_id', 'in', enrollmentIds)
    .where('computed_status', '!=', 'NOT_ELIGIBLE')
    .where('sidh_uploaded_at', 'is not', null)
    .execute();
  return new Map(rows.map((r) => [Number(r.enrollment_id), { hallTicket: r.hall_ticket_number, faMarks: Number(r.fa_marks), faMax: Number(r.fa_max_marks) }]));
}

/** Everything the results of a class depend on. */
async function loadClass(db: Database | Tx, orgId: number, instId: number, year: CourseYear, cycleId: number) {
  const trade = await batchTrade(db, instId, year.batchId);
  const trainees = (await courseYearTrainees(db, instId, year)).filter((t) => SITS_EXAM.has(t.status));
  const ids = trainees.map((t) => t.enrollment_id);
  const chains = await trainingChains(db, orgId, ids, Number(trade.tradeId));
  return {
    trade, trainees, chains,
    subjects: await yearSubjects(db, Number(trade.tradeId), year.courseYear, trade.sessionYear),
    attempts: await attemptsOf(db, chains, year.courseYear),
    eligible: await uploadedEligibility(db, instId, cycleId, year.courseYear, ids),
  };
}

/** Grade of the OJT or project work standing after these attempts; null while a mark is missing or the trade has none. */
function gradeOf(attempts: SavedAttempt[]): string | null {
  const own = attempts[0]!.subjects.filter((s) => s.source === 'ITI_OJT_PROJECT').map((s) => standingOf(attempts).get(s.subjectId)!);
  const max = own.reduce((sum, s) => sum + s.maxMarks, 0);
  if (max === 0 || own.some((s) => s.marks === null)) return null;
  return ojtGrade(own.reduce((sum, s) => sum + s.marks!, 0), max);
}

/** Formative marks as uploaded to SIDH, on the scale of the subject and cut to two decimals. */
const scaled = (e: { faMarks: number; faMax: number }, max: number) => Math.floor((Math.round(e.faMarks * 100) * max) / e.faMax + 1e-9) / 100;

/** Subjects a new attempt is about: all in the first one, later only those not passed yet. */
function openSubjects(attempts: SavedAttempt[], subjects: Subject[]): Pick<Subject, 'id' | 'source' | 'maxMarks' | 'passMarks'>[] {
  if (attempts.length === 0) return subjects;
  const standing = standingOf(attempts);
  return attempts[0]!.subjects.filter((s) => standing.get(s.subjectId)!.result !== 'PASS').map((s) => ({ id: s.subjectId, source: s.source, maxMarks: s.maxMarks, passMarks: s.passMarks }));
}

export function registerResultRoutes(app: FastifyInstance, config: Config): void {
  app.get('/orgs/:orgId/institutes/:instId/exams/results', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.view');
    const query = classQuery.parse(request.query);
    const year = await loadCourseYear(app.db, orgId, instId, query.course_year_id);
    await loadExamCycle(app.db, query.exam_cycle_id);
    const c = await loadClass(app.db, orgId, instId, year, query.exam_cycle_id);
    const subjects = new Map(c.subjects.map((s) => [s.id, s]));
    // A subject taken out of the masters still belongs to results already begun.
    const missing = [...new Set([...c.attempts.values()].flat().flatMap((a) => a.subjects.map((s) => s.subjectId)))].filter((s) => !subjects.has(s));
    if (missing.length > 0) {
      for (const s of await app.db.selectFrom('trade_subjects').select(['id', 'subject_code', 'name', 'assessment_type']).where('id', 'in', missing).execute()) {
        const saved = [...c.attempts.values()].flat().flatMap((a) => a.subjects).find((x) => x.subjectId === Number(s.id))!;
        subjects.set(Number(s.id), { id: Number(s.id), code: s.subject_code, name: s.name, type: s.assessment_type, source: saved.source, maxMarks: saved.maxMarks, passMarks: saved.passMarks });
      }
    }
    return {
      subjects: [...subjects.values()].map((s) => ({ id: s.id, subject_code: s.code, name: s.name, assessment_type: s.type, marks_source: s.source, max_marks: s.maxMarks, pass_marks: s.passMarks })),
      trainees: c.trainees.map((t) => {
        const attempts = c.attempts.get(t.enrollment_id)!;
        const current = attempts.find((a) => a.cycleId === query.exam_cycle_id);
        const eligibility = c.eligible.get(t.enrollment_id);
        const problem = current ? null : newAttemptProblem(attempts);
        return {
          enrollment_id: t.enrollment_id, student_code: t.student_code, student_name: t.student_name, father_name: t.father_name, prn: t.prn, enrollment_status: t.status,
          eligible: eligibility !== undefined, hall_ticket_number: eligibility?.hallTicket ?? null,
          blocked: problem?.code ?? null, next_attempt_no: current || problem ? null : attempts.length + 1,
          open_subject_ids: current ? current.subjects.map((s) => s.subjectId) : problem ? [] : openSubjects(attempts, c.subjects).map((s) => s.id),
          formative_marks: Object.fromEntries(eligibility ? c.subjects.filter((s) => s.source === 'ITI_FORMATIVE').map((s) => [s.id, scaled(eligibility, s.maxMarks)]) : []),
          attempts: attempts.map((a, i) => ({
            id: a.id, attempt_no: a.attemptNo, exam_cycle_id: a.cycleId, exam_cycle_name: a.cycleName, exam_roll_number: a.rollNumber, cbt_centre_name: a.cbtCentre, practical_centre_name: a.practicalCentre, result: a.result, promoted_with_back: promotedWithBack(a, year.courseYear, c.trade), result_declared_on: a.declaredOn, source_reference: a.sourceReference,
            total_marks: a.totalMarks, max_marks: a.maxMarks, percentage: a.percentage, ojt_grade: gradeOf(attempts.slice(0, i + 1)), here: a.instituteId === instId, latest: a === attempts.at(-1),
            subjects: a.subjects.map((s) => ({ trade_subject_id: s.subjectId, marks_obtained: s.marks, max_marks: s.maxMarks, pass_marks: s.passMarks, is_absent: s.absent, marks_source: s.source, result: s.result })),
          })),
        };
      }),
    };
  });

  /** Save marks as a draft, or declare the result. Attempts are numbered here; nobody types them. */
  app.post('/orgs/:orgId/institutes/:instId/exams/results', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'exam.manage');
    const body = resultsBody.parse(request.body);
    const declaredOn = body.result_declared_on ?? null;
    if (declaredOn && !body.source_reference) throw new AppError(422, 'RESULT_REFERENCE_REQUIRED', 'Enter where the result was published, for example the result order or the SIDH page');
    return inTransaction(app.db, async (tx) => {
      const year = await loadCourseYear(tx, orgId, instId, body.course_year_id, true);
      const { cycle } = await loadExamCycle(tx, body.exam_cycle_id);
      if (declaredOn && (declaredOn > indianDate() || declaredOn < (cycle.exam_start_date ?? cycle.eligibility_entry_start))) {
        throw new AppError(422, 'RESULT_DATE_INVALID', 'The result date must be after the exam began and not in the future');
      }
      const c = await loadClass(tx, orgId, instId, year, body.exam_cycle_id);
      if (c.subjects.length === 0) throw new AppError(422, 'TRADE_SUBJECTS_MISSING', 'This trade has no subjects for the course year; the platform administrator adds them under Masters');
      const trainees = new Map(c.trainees.map((t) => [t.enrollment_id, t]));
      assertKnownTrainees(body.trainees, trainees);
      // A transferred trainee's earlier attempts belong to another ITI: lock them with this one.
      const chainIds = body.trainees.flatMap((t) => c.chains.get(t.enrollment_id)!);
      await tx.selectFrom('enrollments').select('id').where('id', 'in', chainIds).orderBy('id').forUpdate().execute();
      const fresh = await attemptsOf(tx, new Map(body.trainees.map((t) => [t.enrollment_id, c.chains.get(t.enrollment_id)!])), year.courseYear);
      const end = await trainingEnd(tx, instId, year.batchId, Number(c.trade.courseYears));
      const examDate = cycle.exam_start_date ?? cycle.eligibility_entry_start;
      const sessionId = await sessionOfExam(tx, examDate, Number(c.trade.sessionId));

      const results = [];
      for (const t of body.trainees) {
        const at = { enrollment_id: t.enrollment_id };
        const attempts = fresh.get(t.enrollment_id)!;
        const eligibility = c.eligible.get(t.enrollment_id);
        let attempt = attempts.find((a) => a.cycleId === body.exam_cycle_id);
        if (!attempt) {
          const problem = newAttemptProblem(attempts);
          if (problem) throw new AppError(422, problem.code, problem.message, at);
          if (!eligibility && !t.without_eligibility_reason) throw new AppError(422, 'ELIGIBILITY_REQUIRED', 'The eligibility of this trainee for the exam is not uploaded to SIDH', at);
          if (trainees.get(t.enrollment_id)!.prn === null) throw new AppError(422, 'PRN_REQUIRED', 'Only a trainee with a PRN can sit the exam', at);
          if (config.AITT_REGISTRATION_MONTHS && end) {
            const expiry = addMonths(end, config.AITT_REGISTRATION_MONTHS);
            await tx.updateTable('enrollments').set({ aitt_registration_expires_on: expiry }).where('id', '=', t.enrollment_id).execute();
            if (examDate > expiry) throw new AppError(422, 'AITT_REGISTRATION_EXPIRED', 'The AITT registration of this trainee ended before this exam', { ...at, expires_on: expiry });
          }
          const attemptNo = attempts.length + 1;
          const attemptId = insertedId(await tx.insertInto('exam_attempts').values({
            organization_id: orgId, institute_id: instId, enrollment_id: t.enrollment_id, course_year: year.courseYear, attempt_no: attemptNo, attempt_type: attemptNo === 1 ? 'MAIN' : 'SUPPLEMENTARY',
            exam_cycle_id: body.exam_cycle_id, academic_session_id: sessionId, entered_by: user.id,
          }).executeTakeFirstOrThrow());
          const open = openSubjects(attempts, c.subjects);
          await tx.insertInto('exam_subject_results').values(open.map((s) => ({
            organization_id: orgId, institute_id: instId, exam_attempt_id: attemptId, trade_subject_id: s.id, max_marks: String(s.maxMarks), pass_marks: String(s.passMarks), marks_source: s.source,
            marks_obtained: s.source === 'ITI_FORMATIVE' && eligibility ? String(scaled(eligibility, s.maxMarks)) : null,
          }))).execute();
          const all = (await attemptsOf(tx, new Map([[t.enrollment_id, c.chains.get(t.enrollment_id)!]]), year.courseYear)).get(t.enrollment_id)!;
          attempts.splice(0, attempts.length, ...all);
          attempt = attempts.at(-1)!;
        }
        for (const m of t.marks) {
          const saved = attempt.subjects.find((s) => s.subjectId === m.trade_subject_id);
          if (!saved) {
            const passed = attempts.some((a) => a.subjects.some((s) => s.subjectId === m.trade_subject_id));
            throw passed ? new AppError(422, 'SUBJECT_ALREADY_PASSED', 'The trainee has already passed this subject', { ...at, trade_subject_id: m.trade_subject_id })
              : new AppError(422, 'UNKNOWN_SUBJECT', 'This subject does not belong to the course year', { ...at, trade_subject_id: m.trade_subject_id });
          }
          const absent = m.is_absent ?? false;
          if (saved.marks === m.marks_obtained && saved.absent === absent) continue;
          if (attempt.declaredOn && saved.result !== 'PENDING') throw new AppError(422, 'RESULT_DECLARED', 'The result is declared; change marks only as a correction with an order', { ...at, trade_subject_id: m.trade_subject_id });
          if (saved.source === 'ITI_FORMATIVE' && eligibility) throw new AppError(422, 'FORMATIVE_FROM_ELIGIBILITY', 'Formative marks are the ones uploaded to SIDH with the eligibility', at);
          if (absent && m.marks_obtained !== null) throw new AppError(422, 'ABSENT_WITH_MARKS', 'An absent trainee has no marks', { ...at, trade_subject_id: m.trade_subject_id });
          if (m.marks_obtained !== null && m.marks_obtained > saved.maxMarks) throw new AppError(422, 'MARKS_ABOVE_MAX', 'The marks are more than the maximum of the subject', { ...at, trade_subject_id: m.trade_subject_id, max_marks: saved.maxMarks });
          await tx.updateTable('exam_subject_results').set({ marks_obtained: m.marks_obtained === null ? null : String(m.marks_obtained), is_absent: absent ? 1 : 0 }).where('id', '=', saved.id).execute();
          Object.assign(saved, { marks: m.marks_obtained, absent });
        }
        const releases = attempt.result === 'WITHHELD' && t.withheld === false;
        if (t.withheld && attempt.declaredOn && attempt.result !== 'WITHHELD') throw new AppError(422, 'RESULT_DECLARED', 'The result is declared; change marks only as a correction with an order', at);
        const declares = declaredOn !== null && (!attempt.declaredOn || releases);
        if (releases && !declaredOn) throw new AppError(422, 'RESULT_DATE_INVALID', 'Enter the date on which the withheld result was released', at);
        await tx.updateTable('exam_attempts').set({
          ...(t.exam_roll_number === undefined ? {} : { exam_roll_number: t.exam_roll_number || null }),
          ...(body.cbt_centre_name === undefined ? {} : { cbt_centre_name: body.cbt_centre_name || null }),
          ...(body.practical_centre_name === undefined ? {} : { practical_centre_name: body.practical_centre_name || null }),
          ...(declares ? { result_declared_on: declaredOn, source_reference: body.source_reference! } : {}),
          entered_by: user.id,
        }).where('id', '=', attempt.id).execute();
        if (declares) attempt.declaredOn = declaredOn;
        await recomputeResults(tx, attempts, { attemptId: attempt.id, value: t.withheld ?? attempt.result === 'WITHHELD' });
        results.push({ enrollment_id: t.enrollment_id, attempt_id: attempt.id, attempt_no: attempt.attemptNo, result: attempt.result });
      }
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: declaredOn ? 'EXAM_RESULTS_DECLARED' : 'EXAM_RESULTS_SAVED', entityType: 'batch_course_year', entityId: year.id, newData: { ...body, results } });
      return { ok: true, results };
    });
  });

  /** An attempt of this institute with every attempt of the same trainee and year, all locked. */
  async function lockAttempt(tx: Tx, orgId: number, instId: number, attemptId: number) {
    const row = await tx
      .selectFrom('exam_attempts as a')
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .select(['a.enrollment_id', 'a.course_year', 'e.batch_id', 'e.student_id'])
      .where('a.organization_id', '=', orgId)
      .where('a.institute_id', '=', instId)
      .where('a.id', '=', attemptId)
      .executeTakeFirst();
    if (!row) throw notFound('Exam attempt');
    // After a transfer the later attempts belong to a newer enrollment of the same student.
    const own = await tx.selectFrom('enrollments').select(['id', 'transferred_from_enrollment_id']).where('organization_id', '=', orgId).where('student_id', '=', row.student_id).orderBy('id').forUpdate().execute();
    let current = Number(row.enrollment_id);
    for (let next = own.find((e) => Number(e.transferred_from_enrollment_id) === current); next; next = own.find((e) => Number(e.transferred_from_enrollment_id) === current)) current = Number(next.id);
    const { tradeId } = await batchTrade(tx, instId, Number(row.batch_id));
    const chains = await trainingChains(tx, orgId, [current], Number(tradeId));
    const chain = chains.get(current)!.includes(Number(row.enrollment_id)) ? chains : await trainingChains(tx, orgId, [Number(row.enrollment_id)], Number(tradeId));
    const attempts = [...(await attemptsOf(tx, chain, row.course_year)).values()][0]!;
    return { courseYear: row.course_year, enrollmentIds: [...chain.values()][0]!, attempts, attempt: attempts.find((a) => a.id === attemptId)! };
  }

  /** Take back an attempt that was started for the wrong trainee or exam; only before its result is declared. */
  app.post('/orgs/:orgId/institutes/:instId/exams/results/:attemptId/remove', async (request) => {
    const { orgId, instId, attemptId } = attemptParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.manage');
    const body = attemptRemoveBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const { attempt } = await lockAttempt(tx, orgId, instId, attemptId);
      if (attempt.declaredOn) throw new AppError(422, 'RESULT_DECLARED', 'The result is declared; change marks only as a correction with an order');
      await tx.deleteFrom('exam_subject_results').where('exam_attempt_id', '=', attemptId).execute();
      await tx.deleteFrom('exam_attempts').where('id', '=', attemptId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'EXAM_ATTEMPT_REMOVED', entityType: 'exam_attempt', entityId: attemptId, oldData: attempt, newData: body });
    });
    return { ok: true };
  });

  /** Change a declared mark by an order (re-evaluation, correction). The old mark and the order are kept. */
  app.post('/orgs/:orgId/institutes/:instId/exams/results/:attemptId/corrections', async (request) => {
    const { orgId, instId, attemptId } = attemptParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'exam.manage');
    const body = correctionBody.parse(request.body);
    return inTransaction(app.db, async (tx) => {
      const { attempts, attempt, enrollmentIds, courseYear } = await lockAttempt(tx, orgId, instId, attemptId);
      if (!attempt.declaredOn) throw new AppError(422, 'RESULT_NOT_DECLARED', 'The result is not declared yet; change the marks directly');
      const subject = attempt.subjects.find((s) => s.subjectId === body.trade_subject_id);
      if (!subject) throw new AppError(422, 'UNKNOWN_SUBJECT', 'This subject does not belong to the course year', { trade_subject_id: body.trade_subject_id });
      const absent = body.is_absent ?? false;
      if (absent && body.marks_obtained !== null) throw new AppError(422, 'ABSENT_WITH_MARKS', 'An absent trainee has no marks');
      if (body.marks_obtained !== null && body.marks_obtained > subject.maxMarks) throw new AppError(422, 'MARKS_ABOVE_MAX', 'The marks are more than the maximum of the subject', { max_marks: subject.maxMarks });
      if (body.marks_obtained === subject.marks && absent === subject.absent) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
      // A marksheet or certificate printed with the old marks has to be called back first.
      const certificate = await tx
        .selectFrom('student_certificates')
        .select(['id', 'certificate_type'])
        .where('organization_id', '=', orgId)
        .where('enrollment_id', 'in', enrollmentIds)
        .where('status', '!=', 'CANCELLED')
        .where((eb) => eb.or([eb('certificate_type', 'in', ['NTC', 'PROVISIONAL_NTC']), eb.and([eb('certificate_type', '=', 'MARKSHEET'), eb('course_year', '=', courseYear)])]))
        .limit(1)
        .executeTakeFirst();
      if (certificate) throw new AppError(422, 'CERTIFICATE_EXISTS', 'Cancel the marksheet or certificate made from the old marks first', { certificate_id: Number(certificate.id), certificate_type: certificate.certificate_type });
      const before = { marks: subject.marks, result: subject.result, attempt: attempt.result };
      await tx.updateTable('exam_subject_results').set({ marks_obtained: body.marks_obtained === null ? null : String(body.marks_obtained), is_absent: absent ? 1 : 0 }).where('id', '=', subject.id).execute();
      Object.assign(subject, { marks: body.marks_obtained, absent });
      await recomputeResults(tx, attempts);
      await tx.insertInto('exam_result_corrections').values({
        organization_id: orgId, institute_id: instId, exam_subject_result_id: subject.id, old_marks: before.marks === null ? null : String(before.marks), new_marks: body.marks_obtained === null ? null : String(body.marks_obtained),
        old_result: before.result, new_result: subject.result, reason: body.reason, order_reference: body.order_reference, corrected_by: user.id,
      }).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'EXAM_RESULT_CORRECTED', entityType: 'exam_attempt', entityId: attemptId, oldData: before, newData: { ...body, result: subject.result, attempt: attempt.result } });
      return { ok: true, subject_result: subject.result, result: attempt.result };
    });
  });

  app.get('/orgs/:orgId/institutes/:instId/exams/results/:attemptId/corrections', async (request) => {
    const { orgId, instId, attemptId } = attemptParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.view');
    const corrections = await app.db
      .selectFrom('exam_result_corrections as x')
      .innerJoin('exam_subject_results as r', (j) => j.onRef('r.id', '=', 'x.exam_subject_result_id').onRef('r.institute_id', '=', 'x.institute_id'))
      .innerJoin('trade_subjects as s', 's.id', 'r.trade_subject_id')
      .innerJoin('users as u', 'u.id', 'x.corrected_by')
      .select(['x.id', 's.name as subject_name', 'x.old_marks', 'x.new_marks', 'x.old_result', 'x.new_result', 'x.reason', 'x.order_reference', 'x.corrected_at', 'u.name as corrected_by_name'])
      .where('x.organization_id', '=', orgId)
      .where('x.institute_id', '=', instId)
      .where('r.exam_attempt_id', '=', attemptId)
      .orderBy('x.id')
      .execute();
    return { corrections };
  });
}
