import type { Database, Tx } from '../db/index.js';
import { AppError } from '../errors.js';

export type SubjectResult = 'PASS' | 'FAIL' | 'ABSENT' | 'PENDING';
export type AttemptResult = 'PENDING' | 'PASS' | 'FAIL' | 'ABSENT' | 'WITHHELD';
export type MarksSource = 'CBT' | 'PRACTICAL_EXAMINER' | 'ITI_OJT_PROJECT' | 'ITI_FORMATIVE';

/** DGT allows the main exam and three supplementary ones. */
const MAX_ATTEMPTS = 4;

/** Who gives the marks. DGT names practical and drawing marks together: the examiners upload both. */
function marksSource(assessmentType: string): MarksSource {
  if (assessmentType === 'TRADE_PRACTICAL' || assessmentType === 'ENGINEERING_DRAWING') return 'PRACTICAL_EXAMINER';
  if (assessmentType === 'OJT_PROJECT') return 'ITI_OJT_PROJECT';
  return assessmentType === 'FORMATIVE' ? 'ITI_FORMATIVE' : 'CBT';
}

/** The marksheet shows OJT or project work as a grade next to the total, not as marks in it (DGT, OJT Guidelines 2026). */
export function ojtGrade(marks: number, max: number): 'A1' | 'A' | 'B' | 'C' {
  const pct = (marks * 100) / max;
  return pct >= 90 ? 'A1' : pct >= 75 ? 'A' : pct >= 60 ? 'B' : 'C';
}

export interface SubjectMarks { marks: number | null; absent: boolean; passMarks: number; source: MarksSource }

/** Result of one subject once the result is declared. There are no grace marks. */
export function decideSubject({ marks, absent, passMarks, source }: SubjectMarks): SubjectResult {
  if (marks !== null) return marks >= passMarks ? 'PASS' : 'FAIL';
  // DGT: no marks from the exam or the examiner means absent. Marks of the ITI itself can still follow.
  return absent || source === 'CBT' || source === 'PRACTICAL_EXAMINER' ? 'ABSENT' : 'PENDING';
}

/** Result of an attempt from the standing of every subject of the year; `sat` are the subjects of this attempt. */
export function decideAttempt(standing: SubjectResult[], sat: { result: SubjectResult; source: MarksSource }[]): Exclude<AttemptResult, 'WITHHELD'> {
  if (standing.every((r) => r === 'PASS')) return 'PASS';
  const exam = sat.filter((s) => s.source === 'CBT' || s.source === 'PRACTICAL_EXAMINER');
  if (exam.length > 0 && exam.every((s) => s.result === 'ABSENT')) return 'ABSENT';
  return standing.some((r) => r === 'FAIL' || r === 'ABSENT') ? 'FAIL' : 'PENDING';
}

/** 18 months after 2026-08-31 is 2028-02-29: a day the month does not have becomes its last day. */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0));
  last.setUTCDate(Math.min(d, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

export interface Subject { id: number; code: string; name: string; type: string; source: MarksSource; maxMarks: number; passMarks: number }

export async function batchTrade(db: Database | Tx, instId: number, batchId: number) {
  return db
    .selectFrom('batches as b')
    .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
    .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
    .innerJoin('academic_intakes as i', 'i.id', 'b.academic_intake_id')
    .innerJoin('academic_sessions as s', 's.id', 'i.academic_session_id')
    .select(['t.id as tradeId', 't.course_years as courseYears', 'u.affiliation_body as affiliationBody', 's.id as sessionId', 's.session_year as sessionYear'])
    .where('b.institute_id', '=', instId)
    .where('b.id', '=', batchId)
    .executeTakeFirstOrThrow();
}

/** Subjects of the trade for a course year, leaving out a syllabus that starts with a later session. */
export async function yearSubjects(db: Database | Tx, tradeId: number, courseYear: number, sessionYear: number): Promise<Subject[]> {
  const rows = await db
    .selectFrom('trade_subjects as t')
    .leftJoin('academic_sessions as s', 's.id', 't.effective_from_session_id')
    .select(['t.id', 't.subject_code', 't.name', 't.assessment_type', 't.max_marks', 't.pass_marks'])
    .where('t.cts_trade_id', '=', tradeId)
    .where('t.course_year', '=', courseYear)
    .where('t.status', '=', 'ACTIVE')
    .where((eb) => eb.or([eb('t.effective_from_session_id', 'is', null), eb('s.session_year', '<=', sessionYear)]))
    .orderBy('t.id')
    .execute();
  return rows.map((r) => ({ id: Number(r.id), code: r.subject_code, name: r.name, type: r.assessment_type, source: marksSource(r.assessment_type), maxMarks: Number(r.max_marks), passMarks: Number(r.pass_marks) }));
}

/**
 * The enrollments that make up one training: the enrollment itself and, after a transfer, the earlier
 * ones in the same trade. Results of the earlier ITI count.
 */
export async function trainingChains(db: Database | Tx, orgId: number, enrollmentIds: number[], tradeId: number): Promise<Map<number, number[]>> {
  const chains = new Map(enrollmentIds.map((e) => [e, [e]]));
  let open = new Map(enrollmentIds.map((e) => [e, e]));
  while (open.size > 0) {
    const rows = await db
      .selectFrom('enrollments as e')
      .innerJoin('enrollments as p', (j) => j.onRef('p.id', '=', 'e.transferred_from_enrollment_id').onRef('p.organization_id', '=', 'e.organization_id'))
      .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'p.batch_id').onRef('b.institute_id', '=', 'p.institute_id'))
      .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
      .select(['e.id', 'p.id as previousId'])
      .where('e.organization_id', '=', orgId)
      .where('e.id', 'in', [...open.keys()])
      .where('u.cts_trade_id', '=', tradeId)
      .execute();
    const next = new Map<number, number>();
    for (const r of rows) {
      const last = open.get(Number(r.id))!;
      chains.get(last)!.push(Number(r.previousId));
      next.set(Number(r.previousId), last);
    }
    open = next;
  }
  return chains;
}

export interface SavedSubject extends SubjectMarks { id: number; subjectId: number; maxMarks: number; result: SubjectResult }
export interface SavedAttempt {
  id: number;
  instituteId: number;
  attemptNo: number;
  cycleId: number;
  cycleName: string;
  cycleType: 'MAINS' | 'SUPPLEMENTARY' | 'LEFTOVER';
  rollNumber: string | null; cbtCentre: string | null; practicalCentre: string | null;
  result: AttemptResult;
  declaredOn: string | null;
  sourceReference: string | null;
  totalMarks: number | null;
  maxMarks: number | null;
  percentage: number | null;
  subjects: SavedSubject[];
}

/** Every attempt of the trainees at one course year, oldest first, keyed by the current enrollment. */
export async function attemptsOf(db: Database | Tx, chains: Map<number, number[]>, courseYear: number): Promise<Map<number, SavedAttempt[]>> {
  const owner = new Map([...chains].flatMap(([current, chain]) => chain.map((e) => [e, current] as const)));
  const result = new Map<number, SavedAttempt[]>([...chains.keys()].map((e) => [e, []]));
  if (owner.size === 0) return result;
  const attempts = await db
    .selectFrom('exam_attempts as a')
    .innerJoin('exam_cycles as c', 'c.id', 'a.exam_cycle_id')
    .selectAll('a')
    .select(['c.name as cycleName', 'c.cycle_type as cycleType'])
    .where('a.enrollment_id', 'in', [...owner.keys()])
    .where('a.course_year', '=', courseYear)
    .orderBy('a.attempt_no')
    .execute();
  const subjects = attempts.length === 0 ? [] : await db.selectFrom('exam_subject_results').selectAll().where('exam_attempt_id', 'in', attempts.map((a) => a.id)).orderBy('id').execute();
  const orNull = (v: string | null) => (v === null ? null : Number(v));
  for (const a of attempts) {
    result.get(owner.get(Number(a.enrollment_id))!)!.push({
      id: Number(a.id), instituteId: Number(a.institute_id), attemptNo: a.attempt_no, cycleId: Number(a.exam_cycle_id), cycleName: a.cycleName, cycleType: a.cycleType, rollNumber: a.exam_roll_number, cbtCentre: a.cbt_centre_name, practicalCentre: a.practical_centre_name, result: a.result, declaredOn: a.result_declared_on,
      sourceReference: a.source_reference, totalMarks: orNull(a.total_marks), maxMarks: orNull(a.max_marks), percentage: orNull(a.percentage),
      subjects: subjects.filter((s) => Number(s.exam_attempt_id) === Number(a.id)).map((s) => ({
        id: Number(s.id), subjectId: Number(s.trade_subject_id), marks: orNull(s.marks_obtained), maxMarks: Number(s.max_marks), passMarks: Number(s.pass_marks), absent: Boolean(s.is_absent), source: s.marks_source, result: s.result,
      })),
    });
  }
  return result;
}

/** The subject rows that count after these attempts: a pass stays, anything else is replaced by a later attempt. */
export function standingOf(attempts: SavedAttempt[]): Map<number, SavedSubject> {
  const standing = new Map<number, SavedSubject>();
  for (const s of attempts.flatMap((a) => a.subjects)) if (standing.get(s.subjectId)?.result !== 'PASS') standing.set(s.subjectId, s);
  return standing;
}

/**
 * Work out every declared attempt of a trainee again from its marks. The subjects of the first attempt are
 * the syllabus of all later ones, so a change of the trade masters does not reach results already begun.
 */
export async function recomputeResults(tx: Tx, attempts: SavedAttempt[], withheld?: { attemptId: number; value: boolean }): Promise<void> {
  const required = attempts[0]?.subjects.map((s) => s.subjectId) ?? [];
  for (const [i, a] of attempts.entries()) {
    if (!a.declaredOn) continue;
    for (const s of a.subjects) {
      const result = decideSubject(s);
      if (result !== s.result) await tx.updateTable('exam_subject_results').set({ result }).where('id', '=', s.id).execute();
      s.result = result;
    }
    const standing = standingOf(attempts.slice(0, i + 1));
    const counted = required.map((r) => standing.get(r)!);
    const isWithheld = withheld?.attemptId === a.id ? withheld.value : a.result === 'WITHHELD';
    const result = isWithheld ? 'WITHHELD' as const : decideAttempt(counted.map((s) => s.result), a.subjects);
    const complete = counted.every((s) => s.result !== 'PENDING');
    const inTotal = counted.filter((s) => s.source !== 'ITI_OJT_PROJECT');
    const paise = (values: number[]) => values.reduce((sum, v) => sum + Math.round(v * 100), 0);
    const [total, max] = [paise(inTotal.map((s) => s.marks ?? 0)), paise(inTotal.map((s) => s.maxMarks))];
    await tx.updateTable('exam_attempts').set({
      result,
      total_marks: complete ? String(total / 100) : null,
      max_marks: complete ? String(max / 100) : null,
      percentage: complete && max > 0 ? String(Math.floor((total * 10000) / max) / 100) : null,
    }).where('id', '=', a.id).execute();
    a.result = result;
  }
}

/** Why this trainee cannot start another attempt, or null. */
export function newAttemptProblem(attempts: SavedAttempt[]): AppError | null {
  const last = attempts.at(-1);
  if (!last) return null;
  if (last.result === 'PASS') return new AppError(422, 'ALREADY_PASSED', 'This trainee has already passed this course year');
  if (last.result === 'PENDING' || last.result === 'WITHHELD') return new AppError(422, 'PREVIOUS_RESULT_PENDING', 'The result of the previous attempt is not declared yet', { attempt_no: last.attemptNo });
  if (attempts.length >= MAX_ATTEMPTS) return new AppError(422, 'ATTEMPTS_EXHAUSTED', 'One main and three supplementary attempts are used up');
  return null;
}

/** The academic session in which an exam is held; a session runs from August to July. */
export async function sessionOfExam(db: Database | Tx, examDate: string, fallbackSessionId: number): Promise<number> {
  const year = Number(examDate.slice(0, 4)) - (Number(examDate.slice(5, 7)) >= 8 ? 0 : 1);
  const session = await db.selectFrom('academic_sessions').select('id').where('session_year', '=', year).executeTakeFirst();
  return Number(session?.id ?? fallbackSessionId);
}

/** Last day of the final course year of a batch, or null while that year is not confirmed. */
export async function trainingEnd(db: Database | Tx, instId: number, batchId: number, courseYears: number): Promise<string | null> {
  const last = await db.selectFrom('batch_course_years').select(['expected_end_date', 'planning_status']).where('institute_id', '=', instId).where('batch_id', '=', batchId).where('course_year', '=', courseYears).executeTakeFirst();
  return last && last.planning_status !== 'PLANNED' ? last.expected_end_date : null;
}

/**
 * DGT, 29.04.2026: for admission year 2025 and later, a first-year trainee of a 2-year trade who fails the Mains is
 * shown as "Promoted with Back". It is a wording only; the subjects not passed stay open.
 */
export const promotedWithBack = (attempt: Pick<SavedAttempt, 'result' | 'cycleType'> | undefined, courseYear: number, trade: { courseYears: number | null; sessionYear: number }) =>
  attempt !== undefined && attempt.result === 'FAIL' && attempt.cycleType === 'MAINS' && courseYear === 1 && trade.courseYears === 2 && trade.sessionYear >= 2025;
