import { expect } from 'vitest';
import { uniq, type makeWorld } from './helpers.js';

type World = Awaited<ReturnType<typeof makeWorld>>;

export const PDF = Buffer.from('%PDF-1.4 test').toString('base64');

let mobileSeq = 500000;

/** Helpers for a class whose training year (2025-09-01 to 2026-08-31) does not depend on the day the tests run. */
export async function makeTraining(w: World) {
  const { app } = w;
  // The test files share one database, so the second file finds the session and intake of the first.
  const known = await app.db.selectFrom('academic_intakes').select('id').where('training_pattern', '=', 'REGULAR').where('training_start_date', '=', '2025-09-01').executeTakeFirst();
  const addIntake = async () => {
    const session = await app.db.insertInto('academic_sessions').values({ session_year: 2025, session_code: 'T2025', label: '2025-27' }).executeTakeFirstOrThrow();
    const intake = await app.db.insertInto('academic_intakes').values({
      academic_session_id: Number(session.insertId), training_pattern: 'REGULAR', admission_start_date: '2025-06-01', admission_end_date: '2025-10-15',
      training_start_date: '2025-09-01', training_period_end_date: '2026-08-31', age_cutoff_date: '2025-08-17', source_order_reference: 'Test order', status: 'ACTIVE',
    }).executeTakeFirstOrThrow();
    return Number(intake.insertId);
  };
  const intakeId = known ? Number(known.id) : await addIntake();
  const sessionId = Number((await app.db.selectFrom('academic_intakes').select('academic_session_id').where('id', '=', intakeId).executeTakeFirstOrThrow()).academic_session_id);
  const categoryId = Number((await app.db.selectFrom('reservation_categories').select('id').where('state_id', '=', w.m.stateId).where('code', '=', 'UR').executeTakeFirstOrThrow()).id);
  const cycle = async (code: string, floor: string | null, extra: object = {}) => Number((await app.db.insertInto('exam_cycles').values({
    code, name: code, cycle_type: 'MAINS', eligibility_entry_start: '2026-06-01', eligibility_entry_end: '2026-06-30', min_attendance_pct: '80.00', min_makeup_attendance_pct: floor, source_order_reference: 'Test order', ...extra,
  }).executeTakeFirstOrThrow()).insertId);

  async function ok(method: string, url: string, token: string, payload?: unknown) {
    const res = await w.inject(method, url, token, payload);
    if (res.statusCode >= 300) throw new Error(`${method} ${url} -> ${res.statusCode} ${res.body}`);
    return res.statusCode === 204 ? null : res.json();
  }

  /** An approved MoU for a DST unit, from before the training year. */
  async function approvedMou(base: string, token: string, unitId: number) {
    const { mouId } = await ok('POST', `${base}/compliance/dst-mous`, token, {
      trade_unit_id: unitId, industry_name: 'Bihar Motors', industry_address: 'Industrial Area', industry_state_id: w.m.stateId, industry_employees: 40, industry_avg_turnover: 10_000_000,
      mou_start_date: '2025-08-01', mou_end_date: '2028-07-31', conversion_type: 'NEW_UNIT',
    });
    for (const kind of ['mou', 'ojt-plan']) await ok('PUT', `${base}/compliance/dst-mous/${mouId}/files/${kind}`, token, { original_name: `${kind}.pdf`, content_base64: PDF });
    await ok('POST', `${base}/compliance/dst-mous/${mouId}/status`, token, { action: 'submit' });
    await ok('POST', `${base}/compliance/dst-mous/${mouId}/status`, token, { action: 'approve', dgt_order_reference: 'DGT/DST/2025/1' });
    return mouId as number;
  }

  async function makeClass(size = 2, trainingMode: 'REGULAR' | 'DST' = 'REGULAR', tradeId = w.m.trade2y) {
    const { orgId, token: admin } = await w.onboard('TRIAL');
    const instId = await w.addInstitute(orgId, admin);
    const base = `/orgs/${orgId}/institutes/${instId}`;
    const { shiftId } = await ok('POST', `${base}/shifts`, admin, { code: 'S1', name: 'First', start_time: '08:00', end_time: '14:00' });
    const unit = await ok('POST', `${base}/trade-units`, admin, { cts_trade_id: tradeId, shift_id: shiftId, sidh_shift_no: 1, unit_no: 1, affiliation_body: 'NCVT', training_mode: trainingMode, sanctioned_seats: 20 });
    await ok('PUT', `${base}/seat-matrix`, admin, { academic_session_id: sessionId, rows: [{ trade_unit_id: unit.tradeUnitId, seats_in_matrix: 20, mapped_instructors: 1 }] });
    if (trainingMode === 'DST') await approvedMou(base, admin, unit.tradeUnitId);
    const { batchId } = await ok('POST', `${base}/batches`, admin, { trade_unit_id: unit.tradeUnitId, academic_intake_id: intakeId, seat_capacity: 20 });
    const enrollmentIds: number[] = [];
    const enroll = async (count: number) => {
      for (let i = 0; i < count; i++) {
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
      return { enrollmentIds };
    };
    await enroll(size);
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
    return { orgId, admin, instId, base, batchId, year, enrollmentIds, instructor, principal, accountant, mark, of, enroll };
  }
  return { ok, makeClass, approvedMou, cycle, intakeId, sessionId, categoryId };
}
export const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;
