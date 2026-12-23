import { indianDate } from '../dates.js';
import type { Database, Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';

export interface CourseYear {
  id: number;
  batchId: number;
  courseYear: number;
  start: string;
  end: string;
}

/** A confirmed course year. `lock` serializes every attendance change of the same batch year. */
export async function loadCourseYear(db: Database | Tx, orgId: number, instId: number, courseYearId: number, lock = false): Promise<CourseYear> {
  let q = db
    .selectFrom('batch_course_years')
    .select(['id', 'batch_id', 'course_year', 'training_start_date', 'expected_end_date', 'planning_status'])
    .where('organization_id', '=', orgId)
    .where('institute_id', '=', instId)
    .where('id', '=', courseYearId);
  if (lock) q = q.forUpdate();
  const row = await q.executeTakeFirst();
  if (!row) throw notFound('Batch course year');
  if (row.planning_status === 'PLANNED' || !row.training_start_date || !row.expected_end_date) {
    throw new AppError(422, 'COURSE_YEAR_NOT_CONFIRMED', 'Confirm this course year with its training dates first');
  }
  return { id: Number(row.id), batchId: Number(row.batch_id), courseYear: Number(row.course_year), start: row.training_start_date, end: row.expected_end_date };
}

/** Trainees of the batch who have reached this course year, with the Indian date on which each one left (if so). */
export async function courseYearTrainees(db: Database | Tx, instId: number, year: CourseYear) {
  const rows = await db
    .selectFrom('enrollments as e')
    .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'e.organization_id'))
    .select(['e.id as enrollment_id', 'e.status', 'e.prn', 'e.ended_at', 's.student_code', 's.full_name as student_name', 's.father_name'])
    .where('e.institute_id', '=', instId)
    .where('e.batch_id', '=', year.batchId)
    .where('e.current_course_year', '>=', year.courseYear)
    .orderBy('s.full_name')
    .orderBy('e.id')
    .execute();
  return rows.map(({ ended_at, ...r }) => ({ ...r, enrollment_id: Number(r.enrollment_id), ended_on: ended_at ? indianDate(new Date(ended_at)) : null }));
}

export function assertKnownTrainees(rows: { enrollment_id: number }[], trainees: Map<number, unknown>): void {
  const seen = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.enrollment_id)) throw new AppError(422, 'DUPLICATE_TRAINEE', 'A trainee is listed twice', { enrollment_id: row.enrollment_id });
    seen.add(row.enrollment_id);
    if (!trainees.has(row.enrollment_id)) throw new AppError(422, 'UNKNOWN_TRAINEE', 'This trainee is not in this batch course year', { enrollment_id: row.enrollment_id });
  }
}
