import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import { indianDate } from '../dates.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { attendancePct, attendanceTotals } from '../services/attendance.js';
import { id, instParams, isoDate } from './params.js';

const isoMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');
const halfDays = z.number().min(0).max(366).multipleOf(0.5);

export const workingDaysBody = z.object({
  days: z
    .array(z.object({
      work_date: isoDate,
      day_type: z.enum(['WORKING', 'HOLIDAY', 'EXAM', 'OJT']),
      remarks: z.string().trim().max(150).nullish(),
    }))
    .min(1)
    .max(400),
});
export const calendarFillBody = z.object({
  from_date: isoDate,
  to_date: isoDate,
  /** 0 = Sunday … 6 = Saturday */
  weekly_off: z.array(z.number().int().min(0).max(6)).max(6).optional(),
});
export const dailyAttendanceBody = z.object({
  attendance_date: isoDate,
  marks: z
    .array(z.object({ enrollment_id: id, status: z.enum(['PRESENT', 'ABSENT', 'LEAVE', 'HALF_DAY', 'OJT_PRESENT']) }))
    .min(1)
    .max(200),
  correction_reason: z.string().trim().min(2).max(255).optional(),
});
export const monthlyAttendanceBody = z.object({
  month: isoMonth,
  working_days: z.number().int().min(0).max(31),
  /** present_days null removes the trainee's total for the month. */
  trainees: z.array(z.object({ enrollment_id: id, present_days: halfDays.nullable() })).min(1).max(200),
});
export const makeupBody = z.object({
  enrollment_id: id,
  exam_cycle_id: id,
  makeup_days: halfDays.refine((v) => v > 0, 'At least half a day'),
  from_date: isoDate,
  to_date: isoDate,
  remarks: z.string().trim().max(255).nullish(),
});
export const makeupUpdate = z.object({
  status: z.enum(['COMPLETED', 'CANCELLED']),
  makeup_days: halfDays.refine((v) => v > 0, 'At least half a day').optional(),
  remarks: z.string().trim().max(255).nullish(),
});

const courseYearParams = z.object({ orgId: id, instId: id, courseYearId: id });
const dayParams = courseYearParams.extend({ workDate: isoDate });
const makeupParams = z.object({ orgId: id, instId: id, makeupId: id });

interface CourseYear {
  id: number;
  batchId: number;
  courseYear: number;
  start: string;
  end: string;
}

/** A confirmed course year. `lock` serializes every attendance change of the same batch year. */
async function loadCourseYear(db: Database | Tx, orgId: number, instId: number, courseYearId: number, lock = false): Promise<CourseYear> {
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

function assertInTraining(year: CourseYear, date: string): void {
  if (date < year.start || date > year.end) {
    throw new AppError(422, 'DATE_OUTSIDE_TRAINING', 'The date is outside the training period of this course year', { training_start_date: year.start, expected_end_date: year.end });
  }
}

/** Trainees of the batch who have reached this course year, with the Indian date on which each one left (if so). */
async function courseYearTrainees(db: Database | Tx, instId: number, year: CourseYear) {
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

function assertKnownTrainees(rows: { enrollment_id: number }[], trainees: Map<number, unknown>): void {
  const seen = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.enrollment_id)) throw new AppError(422, 'DUPLICATE_TRAINEE', 'A trainee is listed twice', { enrollment_id: row.enrollment_id });
    seen.add(row.enrollment_id);
    if (!trainees.has(row.enrollment_id)) throw new AppError(422, 'UNKNOWN_TRAINEE', 'This trainee is not in this batch course year', { enrollment_id: row.enrollment_id });
  }
}

const monthEnd = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

export function registerAttendanceRoutes(app: FastifyInstance): void {
  app.get('/orgs/:orgId/institutes/:instId/attendance/course-years', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'training.view');
    const courseYears = await app.db
      .selectFrom('batch_course_years as y')
      .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'y.batch_id').onRef('b.institute_id', '=', 'y.institute_id'))
      .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .innerJoin('academic_intakes as i', 'i.id', 'b.academic_intake_id')
      .innerJoin('academic_sessions as s', 's.id', 'i.academic_session_id')
      .select([
        'y.id', 'y.batch_id', 'y.course_year', 'y.training_start_date', 'y.expected_end_date', 'y.planning_status',
        'b.batch_code', 't.name as trade_name', 'u.unit_no', 's.label as session_label',
      ])
      .where('y.organization_id', '=', orgId)
      .where('y.institute_id', '=', instId)
      .where('y.planning_status', '!=', 'PLANNED')
      .where('b.status', '!=', 'CANCELLED')
      .orderBy('y.training_start_date', 'desc')
      .orderBy('t.name')
      .orderBy('b.batch_code')
      .execute();
    return { courseYears };
  });

  // ================= Working days =================
  app.get('/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days', async (request) => {
    const { orgId, instId, courseYearId } = courseYearParams.parse(request.params);
    await authorize(request, orgId, instId, 'training.view');
    const { month } = z.object({ month: isoMonth.optional() }).parse(request.query);
    const year = await loadCourseYear(app.db, orgId, instId, courseYearId);
    let q = app.db
      .selectFrom('batch_working_days as d')
      .select(['d.work_date', 'd.day_type', 'd.remarks'])
      .select((eb) => eb.selectFrom('trainee_attendance as a').select(({ fn }) => fn.countAll<number>().as('n'))
        .whereRef('a.institute_id', '=', 'd.institute_id').whereRef('a.batch_course_year_id', '=', 'd.batch_course_year_id').whereRef('a.attendance_date', '=', 'd.work_date').as('marked'))
      .where('d.institute_id', '=', instId)
      .where('d.batch_course_year_id', '=', year.id)
      .orderBy('d.work_date');
    if (month) q = q.where('d.work_date', '>=', `${month}-01`).where('d.work_date', '<=', monthEnd(month));
    const days = (await q.execute()).map((d) => ({ ...d, marked: Number(d.marked) }));
    return { training_start_date: year.start, expected_end_date: year.end, days };
  });

  app.put('/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days', async (request) => {
    const { orgId, instId, courseYearId } = courseYearParams.parse(request.params);
    await authorize(request, orgId, instId, 'training.manage');
    const body = workingDaysBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const year = await loadCourseYear(tx, orgId, instId, courseYearId, true);
      const dates = body.days.map((d) => d.work_date);
      if (new Set(dates).size !== dates.length) throw new AppError(422, 'DUPLICATE_DAY', 'A date is listed twice');
      const marks = await tx
        .selectFrom('trainee_attendance')
        .select(['attendance_date', 'status'])
        .distinct()
        .where('institute_id', '=', instId)
        .where('batch_course_year_id', '=', year.id)
        .where('attendance_date', 'in', dates)
        .execute();
      for (const day of body.days) {
        assertInTraining(year, day.work_date);
        const marked = marks.filter((m) => m.attendance_date === day.work_date);
        if (marked.length > 0 && (day.day_type === 'HOLIDAY' || (day.day_type !== 'OJT' && marked.some((m) => m.status === 'OJT_PRESENT')))) {
          throw new AppError(422, 'DAY_HAS_ATTENDANCE', 'Attendance is already marked on this day', { work_date: day.work_date });
        }
      }
      await tx
        .insertInto('batch_working_days')
        .values(body.days.map((d) => ({ organization_id: orgId, institute_id: instId, batch_course_year_id: year.id, work_date: d.work_date, day_type: d.day_type, remarks: d.remarks || null })))
        .onDuplicateKeyUpdate({ day_type: sql`VALUES(day_type)`, remarks: sql`VALUES(remarks)` })
        .execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'WORKING_DAYS_SAVED', entityType: 'batch_course_year', entityId: year.id, newData: body });
    });
    return { ok: true, saved: body.days.length };
  });

  app.post('/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days/fill', async (request, reply) => {
    const { orgId, instId, courseYearId } = courseYearParams.parse(request.params);
    await authorize(request, orgId, instId, 'training.manage');
    const body = calendarFillBody.parse(request.body);
    const off = new Set(body.weekly_off ?? [0]);
    const added = await inTransaction(app.db, async (tx) => {
      const year = await loadCourseYear(tx, orgId, instId, courseYearId, true);
      if (body.to_date < body.from_date) throw new AppError(422, 'INVALID_DATE_RANGE', 'The end date is before the start date');
      assertInTraining(year, body.from_date);
      assertInTraining(year, body.to_date);
      const days = [];
      for (let t = Date.parse(`${body.from_date}T00:00:00Z`); t <= Date.parse(`${body.to_date}T00:00:00Z`); t += 86_400_000) {
        const date = new Date(t);
        const isOff = off.has(date.getUTCDay());
        days.push({
          organization_id: orgId, institute_id: instId, batch_course_year_id: year.id, work_date: date.toISOString().slice(0, 10),
          day_type: isOff ? 'HOLIDAY' as const : 'WORKING' as const, remarks: isOff ? 'Weekly off' : null,
        });
      }
      const known = new Set((await tx.selectFrom('batch_working_days').select('work_date').where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).execute()).map((d) => d.work_date));
      const fresh = days.filter((d) => !known.has(d.work_date));
      if (fresh.length > 0) await tx.insertInto('batch_working_days').values(fresh).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'WORKING_DAYS_FILLED', entityType: 'batch_course_year', entityId: year.id, newData: { ...body, added: fresh.length } });
      return fresh.length;
    });
    return reply.status(201).send({ added });
  });

  app.delete('/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days/:workDate', async (request, reply) => {
    const { orgId, instId, courseYearId, workDate } = dayParams.parse(request.params);
    await authorize(request, orgId, instId, 'training.manage');
    await inTransaction(app.db, async (tx) => {
      const year = await loadCourseYear(tx, orgId, instId, courseYearId, true);
      const marked = await tx.selectFrom('trainee_attendance').select('enrollment_id').where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('attendance_date', '=', workDate).limit(1).executeTakeFirst();
      if (marked) throw new AppError(422, 'DAY_HAS_ATTENDANCE', 'Attendance is already marked on this day', { work_date: workDate });
      const deleted = await tx.deleteFrom('batch_working_days').where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('work_date', '=', workDate).executeTakeFirst();
      if (Number(deleted.numDeletedRows) === 0) throw notFound('Working day');
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'WORKING_DAY_DELETED', entityType: 'batch_course_year', entityId: year.id, oldData: { work_date: workDate } });
    });
    return reply.status(204).send();
  });

  // ================= Daily attendance =================
  app.get('/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/daily', async (request) => {
    const { orgId, instId, courseYearId } = courseYearParams.parse(request.params);
    await authorize(request, orgId, instId, 'training.view');
    const { date } = z.object({ date: isoDate }).parse(request.query);
    const year = await loadCourseYear(app.db, orgId, instId, courseYearId);
    assertInTraining(year, date);
    const day = await app.db.selectFrom('batch_working_days').select(['work_date', 'day_type', 'remarks']).where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('work_date', '=', date).executeTakeFirst();
    const marks = await app.db
      .selectFrom('trainee_attendance as a')
      .innerJoin('users as u', 'u.id', 'a.marked_by')
      .select(['a.enrollment_id', 'a.status', 'a.marked_at', 'a.correction_reason', 'u.name as marked_by_name'])
      .where('a.institute_id', '=', instId)
      .where('a.batch_course_year_id', '=', year.id)
      .where('a.attendance_date', '=', date)
      .execute();
    const byEnrollment = new Map(marks.map((m) => [Number(m.enrollment_id), m]));
    const trainees = (await courseYearTrainees(app.db, instId, year))
      .filter((t) => byEnrollment.has(t.enrollment_id) || t.ended_on === null || t.ended_on >= date)
      .map((t) => {
        const mark = byEnrollment.get(t.enrollment_id);
        return {
          enrollment_id: t.enrollment_id, student_code: t.student_code, student_name: t.student_name, father_name: t.father_name, enrollment_status: t.status,
          mark: mark?.status ?? null, marked_by_name: mark?.marked_by_name ?? null, marked_at: mark?.marked_at ?? null, correction_reason: mark?.correction_reason ?? null,
        };
      });
    return { date, day: day ?? null, trainees };
  });

  app.put('/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/daily', async (request) => {
    const { orgId, instId, courseYearId } = courseYearParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'training.manage');
    const body = dailyAttendanceBody.parse(request.body);
    const date = body.attendance_date;
    const today = indianDate();
    if (date > today) throw new AppError(422, 'ATTENDANCE_IN_FUTURE', 'Attendance cannot be marked for a future date');
    const result = await inTransaction(app.db, async (tx) => {
      const year = await loadCourseYear(tx, orgId, instId, courseYearId, true);
      assertInTraining(year, date);
      const day = await tx.selectFrom('batch_working_days').select('day_type').where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('work_date', '=', date).executeTakeFirst();
      if (!day) throw new AppError(422, 'DAY_NOT_RECORDED', 'Record this date in the calendar as a working day first');
      if (day.day_type === 'HOLIDAY') throw new AppError(422, 'DAY_IS_HOLIDAY', 'This date is a holiday');
      const trainees = new Map((await courseYearTrainees(tx, instId, year)).map((t) => [t.enrollment_id, t]));
      assertKnownTrainees(body.marks, trainees);
      const ids = body.marks.map((m) => m.enrollment_id);
      const monthly = await tx.selectFrom('trainee_attendance_monthly').select('enrollment_id').where('institute_id', '=', instId).where('enrollment_id', 'in', ids).where('batch_course_year_id', '=', year.id).where('month_start', '=', `${date.slice(0, 7)}-01`).limit(1).executeTakeFirst();
      if (monthly) throw new AppError(422, 'MONTHLY_TOTAL_EXISTS', 'A monthly total is already entered for this month; remove it to mark daily', { enrollment_id: Number(monthly.enrollment_id) });
      const existing = new Map((await tx.selectFrom('trainee_attendance').select(['enrollment_id', 'status']).where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('attendance_date', '=', date).where('enrollment_id', 'in', ids).execute()).map((m) => [Number(m.enrollment_id), m.status]));
      const changed = body.marks.filter((m) => existing.get(m.enrollment_id) !== m.status);
      for (const mark of changed) {
        const endedOn = trainees.get(mark.enrollment_id)!.ended_on;
        if (endedOn !== null && endedOn < date) throw new AppError(422, 'TRAINEE_HAS_LEFT', 'This trainee had left before this date', { enrollment_id: mark.enrollment_id });
        if (mark.status === 'OJT_PRESENT' && day.day_type !== 'OJT') throw new AppError(422, 'NOT_AN_OJT_DAY', 'OJT attendance can be marked only on an OJT day');
      }
      const corrections = changed.filter((m) => existing.has(m.enrollment_id));
      if (corrections.length > 0 && date < today && !body.correction_reason) {
        throw new AppError(422, 'CORRECTION_REASON_REQUIRED', 'Give a reason to change attendance after the day');
      }
      if (changed.length > 0) {
        await tx
          .insertInto('trainee_attendance')
          .values(changed.map((m) => ({
            organization_id: orgId, institute_id: instId, enrollment_id: m.enrollment_id, batch_course_year_id: year.id, attendance_date: date,
            status: m.status, marked_by: user.id, marked_at: sql<Date>`UTC_TIMESTAMP()`, correction_reason: existing.has(m.enrollment_id) ? body.correction_reason ?? null : null,
          })))
          .onDuplicateKeyUpdate({ status: sql`VALUES(status)`, marked_by: sql`VALUES(marked_by)`, marked_at: sql`VALUES(marked_at)`, correction_reason: sql`VALUES(correction_reason)` })
          .execute();
        await audit(tx, request, {
          organizationId: orgId, instituteId: instId, action: corrections.length > 0 ? 'ATTENDANCE_CORRECTED' : 'ATTENDANCE_MARKED', entityType: 'batch_course_year', entityId: year.id,
          oldData: corrections.map((m) => ({ enrollment_id: m.enrollment_id, status: existing.get(m.enrollment_id) })),
          newData: { attendance_date: date, marks: changed, correction_reason: body.correction_reason ?? null },
        });
      }
      return { saved: changed.length, corrected: corrections.length };
    });
    return { ok: true, ...result };
  });

  // ================= Monthly totals (paper registers) =================
  app.get('/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/monthly', async (request) => {
    const { orgId, instId, courseYearId } = courseYearParams.parse(request.params);
    await authorize(request, orgId, instId, 'training.view');
    const { month } = z.object({ month: isoMonth }).parse(request.query);
    const year = await loadCourseYear(app.db, orgId, instId, courseYearId);
    const first = `${month}-01`;
    const totals = new Map((await app.db.selectFrom('trainee_attendance_monthly').select(['enrollment_id', 'working_days', 'present_days']).where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('month_start', '=', first).execute()).map((t) => [Number(t.enrollment_id), t]));
    const daily = new Set((await app.db.selectFrom('trainee_attendance').select('enrollment_id').distinct().where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('attendance_date', '>=', first).where('attendance_date', '<=', monthEnd(month)).execute()).map((r) => Number(r.enrollment_id)));
    const trainees = (await courseYearTrainees(app.db, instId, year))
      .filter((t) => totals.has(t.enrollment_id) || daily.has(t.enrollment_id) || t.ended_on === null || t.ended_on >= first)
      .map((t) => {
        const total = totals.get(t.enrollment_id);
        return {
          enrollment_id: t.enrollment_id, student_code: t.student_code, student_name: t.student_name, father_name: t.father_name, enrollment_status: t.status,
          working_days: total ? Number(total.working_days) : null, present_days: total ? Number(total.present_days) : null, has_daily_marks: daily.has(t.enrollment_id),
        };
      });
    return { month, trainees };
  });

  app.put('/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/monthly', async (request) => {
    const { orgId, instId, courseYearId } = courseYearParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'training.manage');
    const body = monthlyAttendanceBody.parse(request.body);
    const first = `${body.month}-01`;
    const last = monthEnd(body.month);
    if (first > indianDate()) throw new AppError(422, 'ATTENDANCE_IN_FUTURE', 'Attendance cannot be entered for a future month');
    if (body.working_days > Number(last.slice(8))) throw new AppError(422, 'INVALID_WORKING_DAYS', 'The month has fewer days than that');
    if (body.trainees.some((t) => t.present_days !== null && t.present_days > body.working_days)) {
      throw new AppError(422, 'PRESENT_ABOVE_WORKING_DAYS', 'Days present cannot be more than the working days', { constraint: 'chk_attm_days' });
    }
    await inTransaction(app.db, async (tx) => {
      const year = await loadCourseYear(tx, orgId, instId, courseYearId, true);
      if (last < year.start || first > year.end) assertInTraining(year, first);
      const trainees = new Map((await courseYearTrainees(tx, instId, year)).map((t) => [t.enrollment_id, t]));
      assertKnownTrainees(body.trainees, trainees);
      const entered = body.trainees.filter((t) => t.present_days !== null);
      const removed = body.trainees.filter((t) => t.present_days === null).map((t) => t.enrollment_id);
      const left = entered.find((t) => { const on = trainees.get(t.enrollment_id)!.ended_on; return on !== null && on < first; });
      if (left) throw new AppError(422, 'TRAINEE_HAS_LEFT', 'This trainee had left before this month', { enrollment_id: left.enrollment_id });
      if (entered.length > 0) {
        const daily = await tx.selectFrom('trainee_attendance').select('enrollment_id').where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('enrollment_id', 'in', entered.map((t) => t.enrollment_id)).where('attendance_date', '>=', first).where('attendance_date', '<=', last).limit(1).executeTakeFirst();
        if (daily) throw new AppError(422, 'DAILY_ATTENDANCE_EXISTS', 'This month already has daily attendance for this trainee', { enrollment_id: Number(daily.enrollment_id) });
        await tx
          .insertInto('trainee_attendance_monthly')
          .values(entered.map((t) => ({ organization_id: orgId, institute_id: instId, enrollment_id: t.enrollment_id, batch_course_year_id: year.id, month_start: first, working_days: body.working_days, present_days: String(t.present_days), entered_by: user.id, entered_at: sql<Date>`UTC_TIMESTAMP()` })))
          .onDuplicateKeyUpdate({ working_days: sql`VALUES(working_days)`, present_days: sql`VALUES(present_days)`, entered_by: sql`VALUES(entered_by)`, entered_at: sql`VALUES(entered_at)` })
          .execute();
      }
      if (removed.length > 0) {
        await tx.deleteFrom('trainee_attendance_monthly').where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('month_start', '=', first).where('enrollment_id', 'in', removed).execute();
      }
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'MONTHLY_ATTENDANCE_SAVED', entityType: 'batch_course_year', entityId: year.id, newData: body });
    });
    return { ok: true };
  });

  // ================= Percentage and makeup =================
  app.get('/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/summary', async (request) => {
    const { orgId, instId, courseYearId } = courseYearParams.parse(request.params);
    await authorize(request, orgId, instId, 'training.view');
    const query = z.object({ exam_cycle_id: id.optional() }).parse(request.query);
    const year = await loadCourseYear(app.db, orgId, instId, courseYearId);
    const cycle = query.exam_cycle_id ? await loadCycle(app.db, query.exam_cycle_id) : null;
    const minPct = cycle ? cycle.minPct : 80;
    const totals = await attendanceTotals(app.db, instId, year.id);
    const makeups = await app.db
      .selectFrom('attendance_makeups as m')
      .innerJoin('exam_cycles as c', 'c.id', 'm.exam_cycle_id')
      .innerJoin('users as u', 'u.id', 'm.approved_by')
      .select(['m.id', 'm.enrollment_id', 'm.exam_cycle_id', 'c.name as exam_cycle_name', 'm.attendance_pct_before', 'm.makeup_days', 'm.from_date', 'm.to_date', 'm.remarks', 'm.status', 'u.name as approved_by_name'])
      .where('m.institute_id', '=', instId)
      .where('m.batch_course_year_id', '=', year.id)
      .orderBy('m.id')
      .execute();
    const trainees = (await courseYearTrainees(app.db, instId, year)).map((t) => {
      const total = totals.for(t.enrollment_id, t.ended_on);
      const pct = attendancePct(total.presentDays, total.workingDays);
      const makeup = makeups.find((m) => Number(m.enrollment_id) === t.enrollment_id && cycle !== null && Number(m.exam_cycle_id) === cycle.id && m.status !== 'CANCELLED');
      const pctWithMakeup = makeup?.status === 'COMPLETED' ? attendancePct(total.presentDays + Number(makeup.makeup_days), total.workingDays) : pct;
      let result: 'NO_DATA' | 'OK' | 'OK_WITH_MAKEUP' | 'MAKEUP_POSSIBLE' | 'SHORT';
      if (pct === null) result = 'NO_DATA';
      else if (pct >= minPct) result = 'OK';
      else if (pctWithMakeup! >= minPct) result = 'OK_WITH_MAKEUP';
      else if (cycle?.floorPct != null && pct >= cycle.floorPct) result = 'MAKEUP_POSSIBLE';
      else result = 'SHORT';
      return {
        enrollment_id: t.enrollment_id, student_code: t.student_code, student_name: t.student_name, father_name: t.father_name, enrollment_status: t.status,
        working_days: total.workingDays, present_days: total.presentDays, unmarked_days: total.unmarkedDays,
        attendance_pct: pct, attendance_pct_with_makeup: pctWithMakeup, result,
      };
    });
    return { min_attendance_pct: minPct, min_makeup_attendance_pct: cycle?.floorPct ?? null, trainees, makeups };
  });

  /** The Principal approves extra classes: exam.manage, because it decides who may sit the exam. */
  app.post('/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/makeups', async (request, reply) => {
    const { orgId, instId, courseYearId } = courseYearParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'exam.manage');
    const body = makeupBody.parse(request.body);
    if (body.to_date < body.from_date) throw new AppError(422, 'INVALID_DATE_RANGE', 'The end date is before the start date', { constraint: 'chk_mk_dates' });
    const makeupId = await inTransaction(app.db, async (tx) => {
      const year = await loadCourseYear(tx, orgId, instId, courseYearId, true);
      const trainee = (await courseYearTrainees(tx, instId, year)).find((t) => t.enrollment_id === body.enrollment_id);
      if (!trainee) throw new AppError(422, 'UNKNOWN_TRAINEE', 'This trainee is not in this batch course year', { enrollment_id: body.enrollment_id });
      const cycle = await loadCycle(tx, body.exam_cycle_id);
      if (cycle.floorPct === null) throw new AppError(422, 'MAKEUP_NOT_ALLOWED', 'This exam cycle does not allow makeup of attendance');
      const total = (await attendanceTotals(tx, instId, year.id)).for(trainee.enrollment_id, trainee.ended_on);
      const pct = attendancePct(total.presentDays, total.workingDays);
      if (pct === null || total.unmarkedDays > 0) throw new AppError(422, 'ATTENDANCE_INCOMPLETE', 'Mark every working day of this trainee first', { unmarked_days: total.unmarkedDays });
      if (pct >= cycle.minPct || pct < cycle.floorPct) {
        throw new AppError(422, 'ATTENDANCE_NOT_IN_MAKEUP_RANGE', 'Makeup is only for attendance between the makeup limit and the minimum', { attendance_pct: pct, min_makeup_attendance_pct: cycle.floorPct, min_attendance_pct: cycle.minPct });
      }
      const existing = await tx.selectFrom('attendance_makeups').select(['id', 'status']).where('institute_id', '=', instId).where('enrollment_id', '=', body.enrollment_id).where('exam_cycle_id', '=', body.exam_cycle_id).where('batch_course_year_id', '=', year.id).forUpdate().executeTakeFirst();
      if (existing && existing.status !== 'CANCELLED') throw new AppError(409, 'DUPLICATE', 'This trainee already has a makeup for this exam cycle', { key: 'uq_makeup' });
      const values = {
        attendance_pct_before: String(pct), makeup_days: String(body.makeup_days), from_date: body.from_date, to_date: body.to_date,
        remarks: body.remarks || null, status: 'PLANNED' as const, approved_by: user.id,
      };
      let newId: number;
      if (existing) {
        newId = Number(existing.id);
        await tx.updateTable('attendance_makeups').set(values).where('id', '=', existing.id).execute();
      } else {
        newId = insertedId(await tx.insertInto('attendance_makeups').values({ organization_id: orgId, institute_id: instId, enrollment_id: body.enrollment_id, batch_course_year_id: year.id, exam_cycle_id: body.exam_cycle_id, ...values }).executeTakeFirstOrThrow());
      }
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'ATTENDANCE_MAKEUP_APPROVED', entityType: 'attendance_makeup', entityId: newId, newData: { ...body, attendance_pct_before: pct } });
      return newId;
    });
    return reply.status(201).send({ makeupId });
  });

  app.patch('/orgs/:orgId/institutes/:instId/attendance/makeups/:makeupId', async (request) => {
    const { orgId, instId, makeupId } = makeupParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.manage');
    const body = makeupUpdate.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const makeup = await tx.selectFrom('attendance_makeups').selectAll().where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', makeupId).forUpdate().executeTakeFirst();
      if (!makeup) throw notFound('Makeup');
      if (makeup.status !== 'PLANNED') throw new AppError(422, 'INVALID_STATUS', 'Only a planned makeup can be completed or cancelled', { status: makeup.status });
      if (body.status === 'COMPLETED' && makeup.to_date > indianDate()) throw new AppError(422, 'MAKEUP_NOT_FINISHED', 'The makeup classes have not ended yet', { to_date: makeup.to_date });
      await tx
        .updateTable('attendance_makeups')
        .set({ status: body.status, ...(body.makeup_days !== undefined ? { makeup_days: String(body.makeup_days) } : {}), ...(body.remarks !== undefined ? { remarks: body.remarks } : {}) })
        .where('id', '=', makeupId)
        .execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: `ATTENDANCE_MAKEUP_${body.status}`, entityType: 'attendance_makeup', entityId: makeupId, oldData: { status: makeup.status, makeup_days: makeup.makeup_days }, newData: body });
    });
    return { ok: true, status: body.status };
  });
}

async function loadCycle(db: Database | Tx, cycleId: number): Promise<{ id: number; minPct: number; floorPct: number | null }> {
  const cycle = await db.selectFrom('exam_cycles').select(['id', 'min_attendance_pct', 'min_makeup_attendance_pct']).where('id', '=', cycleId).executeTakeFirst();
  if (!cycle) throw notFound('Exam cycle');
  return { id: Number(cycle.id), minPct: Number(cycle.min_attendance_pct), floorPct: cycle.min_makeup_attendance_pct === null ? null : Number(cycle.min_makeup_attendance_pct) };
}
