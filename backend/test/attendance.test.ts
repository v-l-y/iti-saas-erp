import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { indianDate } from '../src/dates.js';
import { attendancePct } from '../src/services/attendance.js';
import { makeWorld, uniq } from './helpers.js';

let w: Awaited<ReturnType<typeof makeWorld>>;
let app: FastifyInstance;
let intakeId: number;
let sessionId: number;
let categoryId: number;
let cycleId: number;
let strictCycleId: number;
let mobileSeq = 500000;

beforeAll(async () => {
  w = await makeWorld();
  app = w.app;
  // A training year that is wholly in the past, so the tests do not depend on the day they run.
  const session = await app.db.insertInto('academic_sessions').values({ session_year: 2025, session_code: 'T2025', label: '2025-27' }).executeTakeFirstOrThrow();
  sessionId = Number(session.insertId);
  const intake = await app.db.insertInto('academic_intakes').values({
    academic_session_id: Number(session.insertId), training_pattern: 'REGULAR', admission_start_date: '2025-06-01', admission_end_date: '2025-10-15',
    training_start_date: '2025-09-01', training_period_end_date: '2026-08-31', age_cutoff_date: '2025-08-17', source_order_reference: 'Test order', status: 'ACTIVE',
  }).executeTakeFirstOrThrow();
  intakeId = Number(intake.insertId);
  categoryId = Number((await app.db.selectFrom('reservation_categories').select('id').where('state_id', '=', w.m.stateId).where('code', '=', 'UR').executeTakeFirstOrThrow()).id);
  const cycle = async (code: string, floor: string | null) => Number((await app.db.insertInto('exam_cycles').values({
    code, name: code, cycle_type: 'MAINS', eligibility_entry_start: '2026-06-01', eligibility_entry_end: '2026-06-30', min_attendance_pct: '80.00', min_makeup_attendance_pct: floor, source_order_reference: 'Test order',
  }).executeTakeFirstOrThrow()).insertId);
  cycleId = await cycle(`ATT-${uniq()}`, '50.00');
  strictCycleId = await cycle(`ATT-${uniq()}`, null);
});
afterAll(async () => { await app?.close(); });

async function ok(method: string, url: string, token: string, payload?: unknown) {
  const res = await w.inject(method, url, token, payload);
  if (res.statusCode >= 300) throw new Error(`${method} ${url} -> ${res.statusCode} ${res.body}`);
  return res.statusCode === 204 ? null : res.json();
}

async function makeClass(size = 2) {
  const { orgId, token: admin } = await w.onboard('TRIAL');
  const instId = await w.addInstitute(orgId, admin);
  const base = `/orgs/${orgId}/institutes/${instId}`;
  const { shiftId } = await ok('POST', `${base}/shifts`, admin, { code: 'S1', name: 'First', start_time: '08:00', end_time: '14:00' });
  const unit = await ok('POST', `${base}/trade-units`, admin, { cts_trade_id: w.m.trade2y, shift_id: shiftId, sidh_shift_no: 1, unit_no: 1, affiliation_body: 'NCVT', training_mode: 'REGULAR', sanctioned_seats: 20 });
  await ok('PUT', `${base}/seat-matrix`, admin, { academic_session_id: sessionId, rows: [{ trade_unit_id: unit.tradeUnitId, seats_in_matrix: 20, mapped_instructors: 1 }] });
  const { batchId } = await ok('POST', `${base}/batches`, admin, { trade_unit_id: unit.tradeUnitId, academic_intake_id: intakeId, seat_capacity: 20 });
  const enrollmentIds: number[] = [];
  for (let i = 0; i < size; i++) {
    const { studentId } = await ok('POST', `/orgs/${orgId}/students`, admin, {
      home_institute_id: instId, full_name: `Trainee ${i} ${uniq()}`, father_name: 'Father Name', mother_name: 'Mother Name', date_of_birth: '2007-01-15', gender: 'MALE',
      reservation_category_id: categoryId, sidh_highest_qualification: '10TH', mobile: `9${100000000 + mobileSeq++}`, address_line: 'Main Road', village_city: 'Patna',
      district_id: w.m.districtId, state_id: w.m.stateId, pin_code: '800001',
    });
    const { admissionId } = await ok('POST', `${base}/admissions`, admin, { student_id: studentId, batch_id: batchId, application_date: '2025-08-20', admission_mode: 'MERIT', seat_category_id: categoryId, medical_fit_on: '2025-08-20' });
    await ok('POST', `${base}/admissions/${admissionId}/submit`, admin);
    await ok('POST', `${base}/admissions/${admissionId}/approve`, admin, { admission_date: '2025-08-20', missing_documents_reason: 'Originals seen' });
    enrollmentIds.push((await ok('POST', `${base}/enrollments`, admin, { admission_id: admissionId })).enrollmentId);
  }
  const instructor = (await w.inviteAndAccept(orgId, admin, 'INSTRUCTOR', instId)).token;
  const principal = (await w.inviteAndAccept(orgId, admin, 'PRINCIPAL', instId)).token;
  const accountant = (await w.inviteAndAccept(orgId, admin, 'ACCOUNTANT', instId)).token;
  const { courseYears } = await ok('GET', `${base}/attendance/course-years`, instructor);
  expect(courseYears).toHaveLength(1);
  const year = `${base}/attendance/course-years/${courseYears[0].id}`;
  const mark = (date: string, statuses: string[], extra: object = {}, token = instructor) => w.inject('PUT', `${year}/daily`, token, {
    attendance_date: date, marks: statuses.map((status, i) => ({ enrollment_id: enrollmentIds[i], status })), ...extra,
  });
  const summary = async (cycle = '') => (await ok('GET', `${year}/summary${cycle}`, instructor)).trainees as { enrollment_id: number; [k: string]: unknown }[];
  const of = async (i: number, cycle = '') => (await summary(cycle)).find((t) => t.enrollment_id === enrollmentIds[i])!;
  return { orgId, admin, instId, base, batchId, year, enrollmentIds, instructor, principal, accountant, mark, of };
}
const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;

describe('attendance', () => {
  it('fills the calendar without overwriting it and marks only recorded working days', async () => {
    const c = await makeClass();
    await ok('PUT', `${c.year}/days`, c.instructor, { days: [{ work_date: '2025-10-02', day_type: 'HOLIDAY', remarks: 'Gandhi Jayanti' }] });
    // 1–7 October 2025: Sunday is the 5th, and the 2nd is already recorded.
    expect((await ok('POST', `${c.year}/days/fill`, c.instructor, { from_date: '2025-10-01', to_date: '2025-10-07' })).added).toBe(6);
    const { days } = await ok('GET', `${c.year}/days?month=2025-10`, c.instructor);
    expect(days.map((d: { day_type: string }) => d.day_type)).toEqual(['WORKING', 'HOLIDAY', 'WORKING', 'WORKING', 'HOLIDAY', 'WORKING', 'WORKING']);
    expect(days[1].remarks).toBe('Gandhi Jayanti');

    expect(code(await c.mark('2025-10-02', ['PRESENT', 'PRESENT']))).toBe('DAY_IS_HOLIDAY');
    expect(code(await c.mark('2025-10-08', ['PRESENT', 'PRESENT']))).toBe('DAY_NOT_RECORDED');
    expect(code(await c.mark('2025-08-20', ['PRESENT', 'PRESENT']))).toBe('DATE_OUTSIDE_TRAINING');
    const tomorrow = indianDate(new Date(Date.now() + 86_400_000));
    expect(code(await c.mark(tomorrow, ['PRESENT', 'PRESENT']))).toBe('ATTENDANCE_IN_FUTURE');
    expect(code(await c.mark('2025-10-01', ['OJT_PRESENT']))).toBe('NOT_AN_OJT_DAY');
    expect((await c.mark('2025-10-01', ['PRESENT', 'ABSENT'])).statusCode).toBe(200);

    expect(code(await w.inject('PUT', `${c.year}/days`, c.instructor, { days: [{ work_date: '2025-10-01', day_type: 'HOLIDAY' }] }))).toBe('DAY_HAS_ATTENDANCE');
    expect(code(await w.inject('DELETE', `${c.year}/days/2025-10-01`, c.instructor))).toBe('DAY_HAS_ATTENDANCE');
    expect((await w.inject('DELETE', `${c.year}/days/2025-10-07`, c.instructor)).statusCode).toBe(204);
  });

  it('needs a reason to change a mark after the day and keeps who changed it', async () => {
    const c = await makeClass();
    await ok('PUT', `${c.year}/days`, c.instructor, { days: [{ work_date: '2025-10-01', day_type: 'WORKING' }] });
    await c.mark('2025-10-01', ['PRESENT', 'ABSENT']);
    expect((await c.mark('2025-10-01', ['PRESENT', 'ABSENT'])).json()).toMatchObject({ saved: 0, corrected: 0 });
    expect(code(await c.mark('2025-10-01', ['PRESENT', 'PRESENT']))).toBe('CORRECTION_REASON_REQUIRED');
    expect((await c.mark('2025-10-01', ['PRESENT', 'PRESENT'], { correction_reason: 'Came late, register checked' }, c.principal)).json()).toMatchObject({ saved: 1, corrected: 1 });
    const { trainees } = await ok('GET', `${c.year}/daily?date=2025-10-01`, c.instructor);
    expect(trainees.find((t: { enrollment_id: number }) => t.enrollment_id === c.enrollmentIds[1])).toMatchObject({ mark: 'PRESENT', marked_by_name: 'PRINCIPAL', correction_reason: 'Came late, register checked' });
  });

  it('counts percentage over daily marks and monthly totals, never both for one month', async () => {
    const c = await makeClass();
    const days = ['2025-10-01', '2025-10-03', '2025-10-04', '2025-10-06'];
    await ok('PUT', `${c.year}/days`, c.instructor, { days: days.map((work_date) => ({ work_date, day_type: 'WORKING' })) });
    expect(await c.of(0)).toMatchObject({ working_days: 4, present_days: 0, unmarked_days: 4 });
    await c.mark(days[0]!, ['PRESENT', 'PRESENT']);
    await c.mark(days[1]!, ['HALF_DAY', 'PRESENT']);
    await c.mark(days[2]!, ['LEAVE', 'PRESENT']);
    expect(await c.of(0)).toMatchObject({ working_days: 4, present_days: 1.5, unmarked_days: 1, attendance_pct: 37.5, result: 'SHORT' });

    const monthly = (month: string, working_days: number, present: (number | null)[]) => w.inject('PUT', `${c.year}/monthly`, c.instructor, { month, working_days, trainees: present.map((present_days, i) => ({ enrollment_id: c.enrollmentIds[i], present_days })) });
    expect(code(await monthly('2025-10', 20, [10]))).toBe('DAILY_ATTENDANCE_EXISTS');
    expect(code(await monthly('2025-11', 20, [20.5]))).toBe('PRESENT_ABOVE_WORKING_DAYS');
    expect(code(await monthly('2025-11', 31, [10]))).toBe('INVALID_WORKING_DAYS');
    expect((await monthly('2025-11', 16, [14.5, 16])).statusCode).toBe(200);
    expect(await c.of(0)).toMatchObject({ working_days: 20, present_days: 16, attendance_pct: 80, result: 'OK' });

    await ok('PUT', `${c.year}/days`, c.instructor, { days: [{ work_date: '2025-11-03', day_type: 'WORKING' }] });
    expect(code(await c.mark('2025-11-03', ['PRESENT']))).toBe('MONTHLY_TOTAL_EXISTS');
    expect(await c.of(0)).toMatchObject({ working_days: 20 });
    expect((await monthly('2025-11', 0, [null])).statusCode).toBe(200);
    expect((await c.mark('2025-11-03', ['PRESENT'])).statusCode).toBe(200);
  });

  it('allows makeup only inside the range of the exam cycle, approved by the principal', async () => {
    const c = await makeClass(3);
    const total = (present: number[]) => ok('PUT', `${c.year}/monthly`, c.instructor, { month: '2025-10', working_days: 20, trainees: present.map((present_days, i) => ({ enrollment_id: c.enrollmentIds[i], present_days })) });
    await total([14, 9, 18]);
    const plan = (i: number, extra: object = {}, token = c.principal) => w.inject('POST', `${c.year}/makeups`, token, { enrollment_id: c.enrollmentIds[i], exam_cycle_id: cycleId, makeup_days: 2, from_date: '2025-11-01', to_date: '2025-11-10', ...extra });
    expect((await plan(0, {}, c.instructor)).statusCode).toBe(403);
    expect(code(await plan(0, { exam_cycle_id: strictCycleId }))).toBe('MAKEUP_NOT_ALLOWED');
    expect(code(await plan(1))).toBe('ATTENDANCE_NOT_IN_MAKEUP_RANGE');
    expect(code(await plan(2))).toBe('ATTENDANCE_NOT_IN_MAKEUP_RANGE');
    const cycle = `?exam_cycle_id=${cycleId}`;
    expect(await c.of(0, cycle)).toMatchObject({ attendance_pct: 70, result: 'MAKEUP_POSSIBLE' });
    const { makeupId } = (await plan(0)).json();
    expect(code(await plan(0))).toBe('DUPLICATE');
    expect((await c.of(0, cycle)).result).toBe('MAKEUP_POSSIBLE');
    const item = `${c.base}/attendance/makeups/${makeupId}`;
    await ok('PATCH', item, c.principal, { status: 'CANCELLED' });
    expect((await plan(0)).json().makeupId).toBe(makeupId);
    await ok('PATCH', item, c.principal, { status: 'COMPLETED' });
    expect(await c.of(0, cycle)).toMatchObject({ attendance_pct: 70, attendance_pct_with_makeup: 80, result: 'OK_WITH_MAKEUP' });
    expect((await c.of(0)).result).toBe('SHORT');
    expect(code(await w.inject('PATCH', item, c.principal, { status: 'CANCELLED' }))).toBe('INVALID_STATUS');
  });

  it('keeps other roles, institutes and batches out', async () => {
    const c = await makeClass(1);
    const other = await makeClass(1);
    expect((await w.inject('GET', `${c.year}/summary`, c.accountant)).statusCode).toBe(403);
    expect((await w.inject('GET', `${c.year}/summary`, other.principal)).statusCode).toBe(403);
    const foreignYear = c.year.split('/').pop();
    expect((await w.inject('GET', `${other.base}/attendance/course-years/${foreignYear}/summary`, other.instructor)).statusCode).toBe(404);
    await ok('PUT', `${c.year}/days`, c.instructor, { days: [{ work_date: '2025-10-01', day_type: 'WORKING' }] });
    const foreign = await w.inject('PUT', `${c.year}/daily`, c.instructor, { attendance_date: '2025-10-01', marks: [{ enrollment_id: other.enrollmentIds[0], status: 'PRESENT' }] });
    expect(code(foreign)).toBe('UNKNOWN_TRAINEE');
  });

  it('moves the batch to Year 2 when that year is confirmed, and keeps the Year 1 register', async () => {
    const c = await makeClass(1);
    const confirmed = await ok('POST', `${c.base}/batches/${c.batchId}/course-years/2/confirm`, c.admin, { training_start_date: '2026-09-01', expected_end_date: '2027-08-31' });
    expect(confirmed.promotedTrainees).toBe(1);
    const { enrollment, statusHistory } = await ok('GET', `${c.base}/enrollments/${c.enrollmentIds[0]}`, c.admin);
    expect(enrollment.current_course_year).toBe(2);
    expect(statusHistory[0]).toMatchObject({ from_course_year: 1, to_course_year: 2 });
    expect((await ok('GET', `${c.base}/attendance/course-years`, c.instructor)).courseYears).toHaveLength(2);
    expect(await c.of(0)).toBeTruthy();
    expect((await ok('POST', `${c.base}/batches/${c.batchId}/course-years/2/confirm`, c.admin, {})).promotedTrainees).toBe(0);
  });

  it('keeps the training dates around the attendance that was taken', async () => {
    const c = await makeClass(1);
    await ok('PUT', `${c.year}/days`, c.instructor, { days: ['2025-09-02', '2025-10-01'].map((work_date) => ({ work_date, day_type: 'WORKING' })) });
    await c.mark('2025-10-01', ['PRESENT']);
    const confirm = (training_start_date: string) => w.inject('POST', `${c.base}/batches/${c.batchId}/course-years/1/confirm`, c.admin, { training_start_date });
    expect(code(await confirm('2025-10-05'))).toBe('ATTENDANCE_OUTSIDE_DATES');
    expect((await confirm('2025-09-15')).statusCode).toBe(201);
    expect(await c.of(0)).toMatchObject({ working_days: 1, present_days: 1 });
  });

  it('cuts the percentage instead of rounding it up to the limit', () => {
    expect(attendancePct(799.5, 1000)).toBe(79.95);
    expect(attendancePct(1599.5, 2000)).toBe(79.97);
    expect(attendancePct(239.5, 299.5)).toBe(79.96);
    expect(attendancePct(0, 0)).toBeNull();
    expect(attendancePct(25, 20)).toBe(100);
  });
});
