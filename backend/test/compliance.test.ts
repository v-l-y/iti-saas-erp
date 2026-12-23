import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { indianDate } from '../src/dates.js';
import { addMonths } from '../src/services/results.js';
import { code, makeTraining, PDF } from './class.js';
import { makeWorld } from './helpers.js';

let w: Awaited<ReturnType<typeof makeWorld>>;
let t: Awaited<ReturnType<typeof makeTraining>>;
beforeAll(async () => {
  w = await makeWorld();
  t = await makeTraining(w);
});
afterAll(async () => w.app.close());

const today = indianDate();

async function makeSchool() {
  const { orgId, token: admin } = await w.onboard('TRIAL');
  const instId = await w.addInstitute(orgId, admin);
  const base = `/orgs/${orgId}/institutes/${instId}`;
  const { shiftId } = await t.ok('POST', `${base}/shifts`, admin, { code: 'S1', name: 'First', start_time: '08:00', end_time: '14:00' });
  const addUnit = async (extra: object = {}) => (await t.ok('POST', `${base}/trade-units`, admin, { cts_trade_id: w.m.trade2y, shift_id: shiftId, sidh_shift_no: 1, unit_no: 1, affiliation_body: 'NCVT', sanctioned_seats: 20, ...extra })).tradeUnitId as number;
  const reminders = async () => (await t.ok('GET', `${base}/compliance/overview`, admin)).reminders as { code: string; subject: string | null; due_date: string | null; urgent: boolean }[];
  const codes = async () => (await reminders()).map((r) => r.code);
  const c = `${base}/compliance`;
  const send = (method: string, path: string, payload?: unknown, token = admin) => w.inject(method, `${c}${path}`, token, payload);
  return { orgId, admin, instId, base, c, addUnit, reminders, codes, send };
}
const person = { employee_code: 'E1', full_name: 'Sunita Devi', mobile: '9876500001', staff_type: 'TRADE_INSTRUCTOR', designation: 'Instructor', employment_type: 'REGULAR', joining_date: '2025-04-01', experience_years: 3.5 };

describe('instructors and NIMS', () => {
  it('maps only an instructor with an IPRN and unmaps one who leaves', async () => {
    const s = await makeSchool();
    const unitId = await s.addUnit();
    const { staffId } = await t.ok('POST', `${s.c}/staff`, s.admin, person);
    expect(code(await s.send('POST', '/staff', person))).toBe('DUPLICATE');
    expect(await s.codes()).toEqual(expect.arrayContaining(['UNIT_NO_INSTRUCTOR', 'INSTRUCTOR_NO_IPRN']));
    const { assignmentId } = await t.ok('POST', `${s.c}/staff/${staffId}/assignments`, s.admin, { trade_unit_id: unitId, subject_role: 'TRADE', assigned_from: '2025-04-01' });
    expect(code(await s.send('POST', `/staff/${staffId}/assignments`, { trade_unit_id: unitId, subject_role: 'TRADE', assigned_from: '2025-05-01' }))).toBe('ALREADY_ASSIGNED');
    expect(code(await s.send('PATCH', `/assignments/${assignmentId}`, { nims_mapped: true }))).toBe('INSTRUCTOR_NOT_APPROVED');
    expect(code(await s.send('POST', `/staff/${staffId}/nims`, { status: 'APPROVED' }))).toBe('IPRN_REQUIRED');
    await t.ok('POST', `${s.c}/staff/${staffId}/nims`, s.admin, { status: 'REGISTERED', authorized_iti_mis_code: 'GR10000001' });
    await t.ok('POST', `${s.c}/staff/${staffId}/nims`, s.admin, { status: 'APPROVED', iprn: `IPRN-${s.instId}` });
    await t.ok('PATCH', `${s.c}/assignments/${assignmentId}`, s.admin, { nims_mapped: true });
    expect(await s.codes()).not.toContain('UNIT_NO_INSTRUCTOR');
    expect(await s.codes()).not.toContain('INSTRUCTOR_NO_IPRN');
    const units = await t.ok('GET', `${s.base}/trade-units`, s.admin);
    expect(Number(units.tradeUnits[0].nims_mapped_instructors)).toBe(1);

    await t.ok('PATCH', `${s.c}/staff/${staffId}`, s.admin, { designation: 'Senior instructor', experience_years: 4 });
    await t.ok('POST', `${s.c}/staff/${staffId}/relieve`, s.admin, { relieving_date: today });
    expect(await s.codes()).toContain('UNIT_NO_INSTRUCTOR');
    const { staff } = await t.ok('GET', `${s.c}/staff`, s.admin);
    expect(staff[0]).toMatchObject({ status: 'RELIEVED', designation: 'Senior instructor', experience_years: 4, assignments: [{ assigned_to: today, nims_mapping_status: 'UNMAPPED' }] });
    expect(code(await s.send('PATCH', `/staff/${staffId}`, { designation: 'X Y' }))).toBe('STAFF_RELIEVED');
  });

  it('refuses office staff, other institutes and people without the permission', async () => {
    const s = await makeSchool();
    const other = await makeSchool();
    const unitId = await s.addUnit();
    const { staffId } = await t.ok('POST', `${s.c}/staff`, s.admin, { ...person, staff_type: 'OFFICE' });
    expect(code(await s.send('POST', `/staff/${staffId}/nims`, { status: 'REGISTERED' }))).toBe('STAFF_NOT_INSTRUCTOR');
    expect(code(await s.send('POST', `/staff/${staffId}/assignments`, { trade_unit_id: unitId, subject_role: 'TRADE', assigned_from: '2025-04-01' }))).toBe('STAFF_NOT_INSTRUCTOR');
    expect((await other.send('PATCH', `/staff/${staffId}`, { designation: 'Hacker' })).statusCode).toBe(404);
    const clerk = (await w.inviteAndAccept(s.orgId, s.admin, 'CLERK', s.instId)).token;
    expect((await s.send('GET', '/staff', undefined, clerk)).statusCode).toBe(403);
    const viewer = (await w.inviteAndAccept(s.orgId, s.admin, 'ORG_VIEWER', null)).token;
    expect((await s.send('GET', '/overview', undefined, viewer)).statusCode).toBe(200);
    expect((await s.send('POST', '/staff', { ...person, employee_code: 'E2' }, viewer)).statusCode).toBe(403);
  });
});

describe('DST', () => {
  const mou = (unitId: number) => ({
    trade_unit_id: unitId, industry_name: 'Bihar Motors', industry_address: 'Industrial Area', industry_state_id: w.m.stateId, industry_employees: 39, industry_avg_turnover: 10_000_000,
    mou_start_date: '2026-01-01', mou_end_date: '2028-12-31', conversion_type: 'CONVERSION_OF_EXISTING_UNIT',
  });

  it('checks the length, the industry and the files before DGT approval', async () => {
    const s = await makeSchool();
    const unitId = await s.addUnit();
    expect(code(await s.send('POST', '/dst-mous', { ...mou(unitId), mou_end_date: '2028-12-30' }))).toBe('DST_MOU_TOO_SHORT');
    const { mouId } = await t.ok('POST', `${s.c}/dst-mous`, s.admin, mou(unitId));
    const act = (body: object) => s.send('POST', `/dst-mous/${mouId}/status`, body);
    expect((await act({ action: 'submit' })).json().error).toMatchObject({ code: 'DST_INDUSTRY_TOO_SMALL', details: { employees: 40 } });
    await t.ok('PATCH', `${s.c}/dst-mous/${mouId}`, s.admin, { industry_employees: 40 });
    expect(code(await act({ action: 'submit' }))).toBe('DST_FILES_MISSING');
    for (const kind of ['mou', 'ojt-plan']) await t.ok('PUT', `${s.c}/dst-mous/${mouId}/files/${kind}`, s.admin, { original_name: 'x.pdf', content_base64: PDF });
    expect(code(await act({ action: 'approve', dgt_order_reference: 'DGT/1' }))).toBe('INVALID_STATUS');
    await t.ok('POST', `${s.c}/dst-mous/${mouId}/status`, s.admin, { action: 'submit' });
    expect(code(await s.send('PATCH', `/dst-mous/${mouId}`, { industry_employees: 50 }))).toBe('INVALID_STATUS');
    expect((await act({ action: 'approve' })).statusCode).toBe(422);
    await t.ok('POST', `${s.c}/dst-mous/${mouId}/status`, s.admin, { action: 'approve', dgt_order_reference: 'DGT/DST/2026/7' });
    expect((await t.ok('GET', `${s.c}/dst-mous`, s.admin)).mous[0]).toMatchObject({ status: 'APPROVED', has_mou_file: true, has_ojt_plan: true, industry_avg_turnover: 10_000_000 });
    expect((await t.ok('GET', `${s.base}/trade-units`, s.admin)).tradeUnits[0].training_mode).toBe('DST');
    expect((await t.ok('GET', `${s.c}/dst-mous/${mouId}/files/mou`, s.admin)).url).toContain('/files/');
    expect(await s.codes()).not.toContain('DST_MOU_MISSING');
  });

  it('reminds six months before the end and about too many third-shift units', async () => {
    const s = await makeSchool();
    const unitId = await s.addUnit({ sidh_shift_no: 3, training_mode: 'DST' });
    expect(await s.codes()).toEqual(expect.arrayContaining(['DST_MOU_MISSING', 'THIRD_SHIFT_EXCESS']));
    const mouId = await t.approvedMou(s.base, s.admin, unitId);
    await w.app.db.updateTable('dst_mous').set({ mou_start_date: addMonths(today, -40), mou_end_date: addMonths(today, 5) }).where('id', '=', mouId).execute();
    expect((await s.reminders()).find((r) => r.code === 'DST_REAPPLY_DUE')).toMatchObject({ due_date: addMonths(today, 5), urgent: true });
    await t.ok('POST', `${s.c}/dst-mous/${mouId}/status`, s.admin, { action: 'terminate', reason: 'Company closed' });
    expect(await s.codes()).toContain('DST_MOU_MISSING');
  });
});

describe('admission rules that need compliance data', () => {
  const student = (instId: number, mobile: string) => ({
    home_institute_id: instId, full_name: 'Ravi Kumar', father_name: 'Father Name', mother_name: 'Mother Name', date_of_birth: '2007-01-15', gender: 'MALE', reservation_category_id: t.categoryId,
    sidh_highest_qualification: '10TH', mobile, address_line: 'Main Road', village_city: 'Patna', district_id: w.m.districtId, state_id: w.m.stateId, pin_code: '800001',
  });
  async function admission(unit: object, extra: object = {}) {
    const s = await makeSchool();
    const unitId = await s.addUnit(unit);
    await t.ok('PUT', `${s.base}/seat-matrix`, s.admin, { academic_session_id: t.sessionId, rows: [{ trade_unit_id: unitId, seats_in_matrix: 20, mapped_instructors: 1 }] });
    const { batchId } = await t.ok('POST', `${s.base}/batches`, s.admin, { trade_unit_id: unitId, academic_intake_id: t.intakeId });
    const { studentId } = await t.ok('POST', `/orgs/${s.orgId}/students`, s.admin, student(s.instId, '9876512345'));
    const { admissionId } = await t.ok('POST', `${s.base}/admissions`, s.admin, { student_id: studentId, batch_id: batchId, application_date: '2025-08-20', admission_mode: 'MERIT', seat_category_id: t.categoryId, medical_fit_on: '2025-08-20', ...extra });
    const act = (step: string, body?: object) => w.inject('POST', `${s.base}/admissions/${admissionId}/${step}`, s.admin, body);
    return { ...s, unitId, act, approve: () => act('approve', { admission_date: '2025-08-20', missing_documents_reason: 'Originals seen' }) };
  }

  it('admits to a DST unit only with an approved MoU', async () => {
    const a = await admission({ training_mode: 'DST' });
    expect((await a.act('submit')).statusCode).toBe(200);
    expect(code(await a.approve())).toBe('DST_MOU_REQUIRED');
    await t.approvedMou(a.base, a.admin, a.unitId);
    expect((await a.approve()).statusCode).toBe(200);
  });

  it('admits private candidates only with a grading of 2.0 or more', async () => {
    const a = await admission({}, { trainee_type: 'PRIVATE' });
    expect(code(await a.act('submit'))).toBe('GRADING_TOO_LOW');
    const grade = (grading_score: number) => t.ok('PUT', `${a.c}/gradings`, a.admin, { academic_session_id: t.sessionId, grading_score, source_reference: 'DGT grading list' });
    await grade(1.99);
    expect((await a.act('submit')).json().error).toMatchObject({ code: 'GRADING_TOO_LOW', details: { grading_score: 1.99 } });
    await grade(2);
    expect((await a.act('submit')).statusCode).toBe(200);
    await w.app.db.updateTable('institutes').set({ ownership: 'PRIVATE' }).where('id', '=', a.instId).execute();
    expect(code(await a.approve())).toBe('PRIVATE_CANDIDATE_GOVT_ONLY');
  });
});

describe('affiliation and records', () => {
  it('renews the affiliation and closes a unit only by an order', async () => {
    const s = await makeSchool();
    const unitId = await s.addUnit({ affiliated_from: '2020-01-01' });
    expect(await s.codes()).toContain('AFFILIATION_DATE_MISSING');
    await w.app.db.updateTable('institutes').set({ affiliation_valid_until: addMonths(today, 6) }).where('id', '=', s.instId).execute();
    expect((await s.reminders()).find((r) => r.code === 'AFFILIATION_RENEWAL_DUE')).toMatchObject({ due_date: addMonths(today, 6) });

    const { eventId } = await t.ok('POST', `${s.c}/affiliation-events`, s.admin, { event_type: 'RENEWAL' });
    const move = (id: number, body: object) => s.send('POST', `/affiliation-events/${id}/status`, body);
    expect((await move(eventId, { status: 'APPLIED', portal_application_no: 'AFF-1' })).statusCode).toBe(200);
    expect(code(await move(eventId, { status: 'APPROVED' }))).toBe('ORDER_REQUIRED');
    expect((await move(eventId, { status: 'APPROVED', order_number: 'DGT/R/1', order_date: '2026-04-01', file: { original_name: 'order.pdf', content_base64: PDF } })).statusCode).toBe(200);
    expect((await t.ok('GET', `${s.c}/overview`, s.admin)).institute).toMatchObject({ affiliation_granted_on: '2026-04-01', affiliation_valid_until: '2032-03-31' });
    expect(code(await move(eventId, { status: 'REJECTED' }))).toBe('INVALID_STATUS');
    expect((await t.ok('GET', `${s.c}/affiliation-events/${eventId}/file`, s.admin)).url).toContain('/files/');

    // An order about one unit leaves the validity of the ITI as it is.
    const oneUnit = await t.ok('POST', `${s.c}/affiliation-events`, s.admin, { event_type: 'RENEWAL', trade_unit_id: unitId });
    expect((await move(oneUnit.eventId, { status: 'APPROVED', order_number: 'DGT/R/2', order_date: '2026-06-01' })).statusCode).toBe(200);
    expect((await t.ok('GET', `${s.c}/overview`, s.admin)).institute).toMatchObject({ affiliation_valid_until: '2032-03-31' });

    expect(code(await s.send('POST', '/affiliation-events', { event_type: 'DE_AFFILIATION' }))).toBe('EVENT_UNIT_REQUIRED');
    expect(code(await s.send('POST', '/affiliation-events', { event_type: 'MERGER', merged_into_institute_id: s.instId }))).toBe('EVENT_MERGER_INSTITUTE');
    const closing = await t.ok('POST', `${s.c}/affiliation-events`, s.admin, { event_type: 'DE_AFFILIATION', trade_unit_id: unitId });
    await t.ok('POST', `${s.c}/affiliation-events/${closing.eventId}/status`, s.admin, { status: 'APPROVED', order_number: 'DGT/D/2', order_date: '2026-05-01' });
    expect((await t.ok('GET', `${s.base}/trade-units`, s.admin)).tradeUnits[0]).toMatchObject({ status: 'DE_AFFILIATED', affiliated_to: '2026-05-01' });
    expect(await w.app.db.selectFrom('trade_unit_affiliation_history').select('affiliation_order_ref').where('trade_unit_id', '=', unitId).execute()).toEqual([{ affiliation_order_ref: 'DGT/D/2' }]);

    expect(code(await s.send('POST', '/affiliation-events', { event_type: 'NAME_CHANGE' }))).toBe('EVENT_NEW_VALUE_REQUIRED');
    const rename = await t.ok('POST', `${s.c}/affiliation-events`, s.admin, { event_type: 'NAME_CHANGE', new_name: 'New Name ITI' });
    await t.ok('POST', `${s.c}/affiliation-events/${rename.eventId}/status`, s.admin, { status: 'APPROVED', order_number: 'DGT/N/3', order_date: '2026-05-02' });
    expect((await t.ok('GET', s.base, s.admin)).institute.official_name).toBe('New Name ITI');
  });

  it('reminds about the newest record of a kind only', async () => {
    const s = await makeSchool();
    const add = (body: object) => t.ok('POST', `${s.c}/records`, s.admin, { record_type: 'WATER_QUALITY_TEST', title: 'Water test', ...body });
    const old = await add({ record_date: '2025-01-10' });
    expect(old.next_due_date).toBe('2025-04-10');
    expect((await s.reminders()).find((r) => r.code === 'RECORD_OVERDUE')).toMatchObject({ subject: 'WATER_QUALITY_TEST', due_date: '2025-04-10' });
    const fresh = await add({ record_date: today, file: { original_name: 'w.pdf', content_base64: PDF } });
    expect(await s.codes()).not.toContain('RECORD_OVERDUE');
    expect((await t.ok('GET', `${s.c}/records/${fresh.recordId}/file`, s.admin)).url).toContain('/files/');
    await add({ record_type: 'FIRE_SAFETY_CERTIFICATE', title: 'Fire NOC', record_date: '2025-02-01', valid_until: addMonths(today, 0) });
    expect(await s.codes()).toContain('RECORD_DUE');
    expect(code(await s.send('POST', '/records', { record_type: 'OTHER', title: 'Later', record_date: '2099-01-01' }))).toBe('DATE_IN_FUTURE');
    await t.ok('POST', `${s.c}/records/${fresh.recordId}/remove`, s.admin, { reason: 'Wrong file' });
    expect(await s.codes()).toContain('RECORD_OVERDUE');
  });
});
