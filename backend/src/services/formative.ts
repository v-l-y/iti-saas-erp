import type { Database, Tx } from '../db/index.js';
import type { CourseYear } from './course-years.js';

export type Party = 'ITI' | 'INDUSTRY';
/** Why a formative percentage cannot be trusted yet. */
export type FormativeProblem = 'NO_MARKS' | 'MARKS_MISSING' | 'PARTY_MISSING' | 'SCHEME_MISMATCH';

export interface PartyTotal { marks: number; max: number }
export interface FormativeTotal {
  marks: number;
  max: number;
  /** Cut to two decimals, so 59.99 never passes as 60; null without marks. */
  pct: number | null;
  missing: number;
  problem: FormativeProblem | null;
}

const hundredths = (value: string | number) => BigInt(Math.round(Number(value) * 100));

/**
 * Formative result out of the maximum of the scheme (`schemeMax`, null when neither the exam cycle nor
 * the trade states one). In DST the ITI and the industry partner weigh the same, whatever maximum each
 * one marks out of: the result is the mean of their two percentages.
 */
export function formativeTotal(totals: Record<Party, PartyTotal>, missing: number, isDst: boolean, schemeMax: number | null): FormativeTotal {
  const { ITI: iti, INDUSTRY: industry } = totals;
  if (iti.max === 0 && (!isDst || industry.max === 0)) return { marks: 0, max: schemeMax ?? 0, pct: null, missing, problem: 'NO_MARKS' };
  let problem: FormativeProblem | null = missing > 0 ? 'MARKS_MISSING' : null;
  if (!isDst) {
    const pct = Number((hundredths(iti.marks) * 10000n) / hundredths(iti.max)) / 100;
    if (!problem && schemeMax !== null && iti.max !== schemeMax) problem = 'SCHEME_MISMATCH';
    return { marks: iti.marks, max: iti.max, pct, missing, problem };
  }
  // Mean of the two fractions with a missing party counted as nothing, on whole numbers.
  const [a, b] = [hundredths(iti.marks), hundredths(iti.max || 1)];
  const [c, d] = [hundredths(industry.marks), hundredths(industry.max || 1)];
  const [top, bottom] = [a * d + c * b, 2n * b * d];
  const max = schemeMax ?? Math.max(iti.max, industry.max);
  if (iti.max === 0 || industry.max === 0) problem = 'PARTY_MISSING';
  else if (!problem && schemeMax !== null && [iti.max, industry.max].some((m) => m !== schemeMax && m * 2 !== schemeMax)) problem = 'SCHEME_MISMATCH';
  return { marks: Number((top * hundredths(max)) / bottom) / 100, max, pct: Number((top * 10000n) / bottom) / 100, missing, problem };
}

/** The trade unit's training mode and the formative maximum of the trade's scheme for a course year. */
export async function formativeScheme(db: Database | Tx, instId: number, year: CourseYear): Promise<{ isDst: boolean; schemeMax: number | null }> {
  const unit = await db
    .selectFrom('batches as b')
    .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
    .select(['u.training_mode', 'u.cts_trade_id'])
    .where('b.institute_id', '=', instId)
    .where('b.id', '=', year.batchId)
    .executeTakeFirstOrThrow();
  const subjects = await db
    .selectFrom('trade_subjects')
    .select('max_marks')
    .where('cts_trade_id', '=', unit.cts_trade_id)
    .where('course_year', '=', year.courseYear)
    .where('assessment_type', '=', 'FORMATIVE')
    .where('status', '=', 'ACTIVE')
    .execute();
  return { isDst: unit.training_mode === 'DST', schemeMax: subjects.length > 0 ? subjects.reduce((sum, s) => sum + Number(s.max_marks), 0) : null };
}

export const componentKey = (party: string, name: string) => `${party}|${name}`;

/** Every formative mark of a batch course year, grouped into components and trainees. */
export async function formativeMarks(db: Database | Tx, instId: number, courseYearId: number) {
  const rows = await db
    .selectFrom('formative_assessment_marks')
    .select(['id', 'enrollment_id', 'assessment_component', 'assessed_by_party', 'max_marks', 'marks_obtained', 'assessed_on', 'assessed_by_staff_id', 'locked_at'])
    .where('institute_id', '=', instId)
    .where('batch_course_year_id', '=', courseYearId)
    .orderBy('id')
    .execute();
  const components = new Map<string, { assessment_component: string; assessed_by_party: Party; max_marks: number; assessed_on: string | null; assessed_by_staff_id: number | null }>();
  const byTrainee = new Map<number, { marks: Map<string, number>; locked: boolean }>();
  for (const r of rows) {
    const key = componentKey(r.assessed_by_party, r.assessment_component);
    if (!components.has(key)) components.set(key, { assessment_component: r.assessment_component, assessed_by_party: r.assessed_by_party, max_marks: Number(r.max_marks), assessed_on: r.assessed_on, assessed_by_staff_id: r.assessed_by_staff_id === null ? null : Number(r.assessed_by_staff_id) });
    const own = byTrainee.get(Number(r.enrollment_id)) ?? { marks: new Map<string, number>(), locked: false };
    own.marks.set(key, Number(r.marks_obtained));
    own.locked ||= r.locked_at !== null;
    byTrainee.set(Number(r.enrollment_id), own);
  }
  return {
    components: [...components.values()],
    of: (enrollmentId: number) => byTrainee.get(enrollmentId) ?? { marks: new Map<string, number>(), locked: false },
    total(enrollmentId: number, isDst: boolean, schemeMax: number | null): FormativeTotal {
      const own = byTrainee.get(enrollmentId);
      const totals: Record<Party, PartyTotal> = { ITI: { marks: 0, max: 0 }, INDUSTRY: { marks: 0, max: 0 } };
      if (!own) return formativeTotal(totals, components.size, isDst, schemeMax);
      let missing = 0;
      for (const [key, c] of components) {
        const mark = own.marks.get(key);
        // Marks uploaded to SIDH stay as they were; a component added to the class later is not theirs.
        if (mark === undefined && own.locked) continue;
        if (mark === undefined) missing += 1;
        const total = totals[c.assessed_by_party];
        total.marks = Math.round((total.marks + (mark ?? 0)) * 100) / 100;
        total.max = Math.round((total.max + c.max_marks) * 100) / 100;
      }
      return formativeTotal(totals, missing, isDst, schemeMax);
    },
  };
}
