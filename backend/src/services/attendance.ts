import { indianDate } from '../dates.js';
import type { Database, Tx } from '../db/index.js';

export interface AttendanceTotal {
  workingDays: number;
  presentDays: number;
  /** Working days that have passed without a mark; they count as not present until marked. */
  unmarkedDays: number;
}

const DAY_VALUE: Record<string, number> = { PRESENT: 1, OJT_PRESENT: 1, HALF_DAY: 0.5, ABSENT: 0, LEAVE: 0 };

/** Percentage cut (not rounded) to two decimals, so 79.996 never passes as 80; null without working days. */
export function attendancePct(presentDays: number, workingDays: number): number | null {
  if (workingDays <= 0) return null;
  // Days are multiples of 0.5, so doubling keeps the division on whole numbers.
  return Math.min(100, Math.floor((presentDays * 2 * 10000) / (workingDays * 2)) / 100);
}

/**
 * Attendance of a batch course year so far. The denominator is every recorded day except holidays,
 * up to yesterday, plus today once the trainee is marked. A month entered as a total from the paper
 * register replaces the calendar for that trainee and month. Days after the trainee left do not count.
 */
export async function attendanceTotals(db: Database | Tx, instId: number, courseYearId: number): Promise<{ for: (enrollmentId: number, endedOn: string | null) => AttendanceTotal }> {
  const today = indianDate();
  const days = await db.selectFrom('batch_working_days').select('work_date').where('institute_id', '=', instId).where('batch_course_year_id', '=', courseYearId).where('day_type', '!=', 'HOLIDAY').where('work_date', '<=', today).execute();
  const marks = await db.selectFrom('trainee_attendance').select(['enrollment_id', 'attendance_date', 'status']).where('institute_id', '=', instId).where('batch_course_year_id', '=', courseYearId).execute();
  const months = await db.selectFrom('trainee_attendance_monthly').select(['enrollment_id', 'month_start', 'working_days', 'present_days']).where('institute_id', '=', instId).where('batch_course_year_id', '=', courseYearId).execute();

  const marksOf = new Map<number, Map<string, string>>();
  for (const m of marks) {
    const key = Number(m.enrollment_id);
    if (!marksOf.has(key)) marksOf.set(key, new Map());
    marksOf.get(key)!.set(m.attendance_date, m.status);
  }
  const monthsOf = new Map<number, typeof months>();
  for (const m of months) {
    const key = Number(m.enrollment_id);
    monthsOf.set(key, [...(monthsOf.get(key) ?? []), m]);
  }

  return {
    for(enrollmentId, endedOn) {
      const own = marksOf.get(enrollmentId) ?? new Map<string, string>();
      const total: AttendanceTotal = { workingDays: 0, presentDays: 0, unmarkedDays: 0 };
      const covered = new Set<string>();
      for (const m of monthsOf.get(enrollmentId) ?? []) {
        covered.add(m.month_start.slice(0, 7));
        total.workingDays += Number(m.working_days);
        total.presentDays += Number(m.present_days);
      }
      for (const { work_date } of days) {
        const mark = own.get(work_date);
        if (covered.has(work_date.slice(0, 7))) continue;
        if (mark === undefined && (work_date === today || (endedOn !== null && work_date > endedOn))) continue;
        total.workingDays += 1;
        if (mark === undefined) total.unmarkedDays += 1;
        else total.presentDays += DAY_VALUE[mark] ?? 0;
      }
      return total;
    },
  };
}
