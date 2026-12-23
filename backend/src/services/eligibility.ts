import type { Database, Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { attendancePct, attendanceTotals } from './attendance.js';
import { courseYearTrainees, type CourseYear } from './course-years.js';
import { formativeMarks, formativeScheme, type FormativeProblem } from './formative.js';

export const ELIGIBILITY_REASONS = ['ATTENDANCE', 'DECLARATION', 'FA', 'FA_INCOMPLETE', 'CBT_FEE', 'PRACTICAL_FEE', 'LEARNING_HOURS', 'OJT_HOURS', 'PRN', 'PASSED'] as const;
export type EligibilityReason = (typeof ELIGIBILITY_REASONS)[number];
export type EligibilityStatus = 'ELIGIBLE' | 'ELIGIBLE_WITH_MAKEUP' | 'NOT_ELIGIBLE';

export interface ExamCycleRules {
  id: number;
  minAttendancePct: number;
  minMakeupPct: number | null;
  minFaPct: number;
  faMaxMarks: number | null;
  cbtFeeRequired: boolean;
  cbtFee: number | null;
  practicalFeeRequired: boolean;
  minLearningHours: number | null;
  minOjtHours: number | null;
}

export interface EligibilityFacts {
  attendancePct: number;
  attendancePctWithMakeup: number;
  makeupDays: number;
  faPct: number;
  faProblem: FormativeProblem | null;
  cbtFeePaid: boolean;
  practicalFeePaid: boolean;
  learningHours: number | null;
  ojtHours: number | null;
  hasPrn: boolean;
  declared: boolean;
  /** The course year is passed in another exam, so there is nothing left to sit. */
  passedBefore?: boolean;
}

/** Every limit comes from the exam cycle, because DGT changes or relaxes them per circular. */
export function decideEligibility(rules: ExamCycleRules, facts: EligibilityFacts): { status: EligibilityStatus; reasons: EligibilityReason[] } {
  if (facts.passedBefore) return { status: 'NOT_ELIGIBLE', reasons: ['PASSED'] };
  const reasons: EligibilityReason[] = [];
  const withMakeup = facts.attendancePct < rules.minAttendancePct;
  if (withMakeup) {
    const madeUp = facts.makeupDays > 0 && rules.minMakeupPct !== null && facts.attendancePct >= rules.minMakeupPct && facts.attendancePctWithMakeup >= rules.minAttendancePct;
    if (!madeUp) reasons.push('ATTENDANCE');
    else if (!facts.declared) reasons.push('DECLARATION');
  }
  if (facts.faProblem !== null) reasons.push('FA_INCOMPLETE');
  else if (facts.faPct < rules.minFaPct) reasons.push('FA');
  if (rules.cbtFeeRequired && !facts.cbtFeePaid) reasons.push('CBT_FEE');
  if (rules.practicalFeeRequired && !facts.practicalFeePaid) reasons.push('PRACTICAL_FEE');
  if (rules.minLearningHours !== null && (facts.learningHours ?? 0) < rules.minLearningHours) reasons.push('LEARNING_HOURS');
  if (rules.minOjtHours !== null && (facts.ojtHours ?? 0) < rules.minOjtHours) reasons.push('OJT_HOURS');
  if (!facts.hasPrn) reasons.push('PRN');
  return { status: reasons.length > 0 ? 'NOT_ELIGIBLE' : withMakeup ? 'ELIGIBLE_WITH_MAKEUP' : 'ELIGIBLE', reasons };
}

export async function loadExamCycle(db: Database | Tx, cycleId: number) {
  const c = await db.selectFrom('exam_cycles').selectAll().where('id', '=', cycleId).executeTakeFirst();
  if (!c) throw notFound('Exam cycle');
  const orNull = (v: string | number | null) => (v === null ? null : Number(v));
  const rules: ExamCycleRules = {
    id: Number(c.id), minAttendancePct: Number(c.min_attendance_pct), minMakeupPct: orNull(c.min_makeup_attendance_pct), minFaPct: Number(c.min_fa_pct), faMaxMarks: orNull(c.fa_max_marks),
    cbtFeeRequired: Boolean(c.cbt_fee_required), cbtFee: orNull(c.cbt_fee_per_trainee), practicalFeeRequired: Boolean(c.practical_fee_required), minLearningHours: orNull(c.min_learning_hours), minOjtHours: orNull(c.min_ojt_hours),
  };
  return { rules, cycle: c, trainingPattern: c.training_pattern };
}

/** Amounts paid per trainee and fee type in an exam cycle, in paise; null when nothing was recorded. */
export async function examFeesPaid(db: Database | Tx, instId: number, cycleId: number, enrollmentIds: number[]): Promise<(enrollmentId: number, feeType: 'CBT' | 'PRACTICAL') => number | null> {
  const paid = new Map<string, number>();
  if (enrollmentIds.length > 0) {
    const rows = await db
      .selectFrom('exam_fee_payment_items as i')
      .innerJoin('exam_fee_payments as p', (j) => j.onRef('p.id', '=', 'i.exam_fee_payment_id').onRef('p.institute_id', '=', 'i.institute_id'))
      .select(['i.enrollment_id', 'p.fee_type', 'i.amount'])
      .where('i.institute_id', '=', instId)
      .where('p.exam_cycle_id', '=', cycleId)
      .where('i.enrollment_id', 'in', enrollmentIds)
      .execute();
    for (const r of rows) {
      const key = `${Number(r.enrollment_id)}|${r.fee_type}`;
      paid.set(key, (paid.get(key) ?? 0) + Math.round(Number(r.amount) * 100));
    }
  }
  return (enrollmentId, feeType) => paid.get(`${enrollmentId}|${feeType}`) ?? null;
}

/** Trainees who can sit an exam from this batch: those in training and those who completed it. */
const SITS_EXAM = new Set(['PROVISIONAL', 'ACTIVE', 'COMPLETED']);

export interface EligibilityInput { learningHours: number | null; ojtHours: number | null; declared: boolean }

/** Eligibility of every trainee of a batch course year from the records as they are now. */
export async function computeEligibility(db: Database | Tx, instId: number, year: CourseYear, cycleId: number, input: (enrollmentId: number) => EligibilityInput) {
  const { rules, trainingPattern } = await loadExamCycle(db, cycleId);
  const intake = await db.selectFrom('batches as b').innerJoin('academic_intakes as i', 'i.id', 'b.academic_intake_id').select('i.training_pattern').where('b.institute_id', '=', instId).where('b.id', '=', year.batchId).executeTakeFirstOrThrow();
  if (trainingPattern !== 'ALL' && trainingPattern !== intake.training_pattern) {
    throw new AppError(422, 'EXAM_CYCLE_NOT_FOR_BATCH', 'This exam cycle is for another training pattern', { training_pattern: trainingPattern });
  }
  const { isDst, schemeMax: tradeMax } = await formativeScheme(db, instId, year);
  const schemeMax = rules.faMaxMarks ?? tradeMax;
  const marks = await formativeMarks(db, instId, year.id);
  const attendance = await attendanceTotals(db, instId, year.id);
  const makeups = new Map((await db.selectFrom('attendance_makeups').select(['enrollment_id', 'makeup_days']).where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('exam_cycle_id', '=', cycleId).where('status', '=', 'COMPLETED').execute()).map((m) => [Number(m.enrollment_id), Number(m.makeup_days)]));
  const trainees = (await courseYearTrainees(db, instId, year)).filter((t) => SITS_EXAM.has(t.status));
  const paid = await examFeesPaid(db, instId, cycleId, trainees.map((t) => t.enrollment_id));
  const attempts = trainees.length === 0 ? [] : await db.selectFrom('exam_attempts').select(['enrollment_id', 'exam_cycle_id', 'result']).where('institute_id', '=', instId).where('course_year', '=', year.courseYear).where('enrollment_id', 'in', trainees.map((t) => t.enrollment_id)).execute();
  const sat = new Set(attempts.filter((a) => Number(a.exam_cycle_id) === cycleId).map((a) => Number(a.enrollment_id)));
  const passed = new Set(attempts.filter((a) => a.result === 'PASS').map((a) => Number(a.enrollment_id)));

  const rows = trainees.map((t) => {
    const { learningHours, ojtHours, declared } = input(t.enrollment_id);
    const total = attendance.for(t.enrollment_id, t.ended_on);
    const makeupDays = makeups.get(t.enrollment_id) ?? 0;
    const pct = attendancePct(total.presentDays, total.workingDays) ?? 0;
    const pctWithMakeup = attendancePct(total.presentDays + makeupDays, total.workingDays) ?? 0;
    const fa = marks.total(t.enrollment_id, isDst, schemeMax);
    const cbtPaid = paid(t.enrollment_id, 'CBT');
    const facts: EligibilityFacts = {
      attendancePct: pct, attendancePctWithMakeup: pctWithMakeup, makeupDays, faPct: fa.pct ?? 0, faProblem: fa.problem,
      cbtFeePaid: cbtPaid !== null && cbtPaid >= Math.round((rules.cbtFee ?? 0) * 100), practicalFeePaid: paid(t.enrollment_id, 'PRACTICAL') !== null,
      learningHours, ojtHours, hasPrn: t.prn !== null && t.status !== 'PROVISIONAL', declared,
      passedBefore: passed.has(t.enrollment_id) && !sat.has(t.enrollment_id),
    };
    const { status, reasons } = decideEligibility(rules, facts);
    return {
      enrollment_id: t.enrollment_id, student_code: t.student_code, student_name: t.student_name, father_name: t.father_name, prn: t.prn, enrollment_status: t.status,
      working_days: total.workingDays, present_days: total.presentDays, unmarked_days: total.unmarkedDays, makeup_days: makeupDays, attendance_pct: pct, attendance_pct_with_makeup: pctWithMakeup,
      fa_marks: fa.marks, fa_max_marks: fa.max, fa_pct: fa.pct ?? 0, fa_problem: fa.problem, cbt_fee_paid: facts.cbtFeePaid, practical_fee_paid: facts.practicalFeePaid,
      learning_hours: learningHours, ojt_hours: ojtHours, needs_declaration: status === 'ELIGIBLE_WITH_MAKEUP' || reasons.includes('DECLARATION'), status, reasons,
    };
  });
  return { rules, schemeMax, rows };
}
export type EligibilityRow = Awaited<ReturnType<typeof computeEligibility>>['rows'][number];
