import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { indianDate } from '../src/dates.js';
import { splitSeats } from '../src/services/admission-rules.js';
import { code, makeTraining } from './class.js';
import { runPrnCutoff } from '../src/workers/prn-cutoff.js';
import { makeWorld, uniq } from './helpers.js';

let w: Awaited<ReturnType<typeof makeWorld>>;
let t: Awaited<ReturnType<typeof makeTraining>>;
let app: FastifyInstance;
beforeAll(async () => {
  w = await makeWorld();
  t = await makeTraining(w);
  app = w.app;
});
afterAll(async () => { await app.close(); });

const day = (offset: number) => indianDate(new Date(Date.now() + offset * 86_400_000));
type Class = Awaited<ReturnType<typeof t.makeClass>>;
const studentOf = async (c: Class, i = 0) => Number((await app.db.selectFrom('enrollments').select('student_id').where('institute_id', '=', c.instId).where('id', '=', c.enrollmentIds[i]!).executeTakeFirstOrThrow()).student_id);

/** A second ITI of the same society with a unit and batch of the trade. */
async function secondIti(c: Class, tradeId = w.m.trade2y) {
  const instId = await w.addInstitute(c.orgId, c.admin);
  return { instId, ...(await unitAndBatch(`/orgs/${c.orgId}/institutes/${instId}`, c.admin, tradeId)) };
}
async function unitAndBatch(base: string, admin: string, tradeId: number, shift = { code: 'S1', name: 'First', start_time: '08:00', end_time: '14:00' }) {
  const { shiftId } = await t.ok('POST', `${base}/shifts`, admin, shift);
  const { tradeUnitId } = await t.ok('POST', `${base}/trade-units`, admin, { cts_trade_id: tradeId, shift_id: shiftId, sidh_shift_no: 1, unit_no: 1, affiliation_body: 'NCVT', sanctioned_seats: 20 });
  const known = (await t.ok('GET', `${base}/seat-matrix?session_id=${t.sessionId}`, admin)).seatMatrix as { trade_unit_id: number; seats_in_matrix: number; mapped_instructors: number }[];
  await t.ok('PUT', `${base}/seat-matrix`, admin, { academic_session_id: t.sessionId, rows: [...known.map((r) => ({ trade_unit_id: r.trade_unit_id, seats_in_matrix: r.seats_in_matrix, mapped_instructors: r.mapped_instructors })), { trade_unit_id: tradeUnitId, seats_in_matrix: 20, mapped_instructors: 1 }] });
  const { batchId } = await t.ok('POST', `${base}/batches`, admin, { trade_unit_id: tradeUnitId, academic_intake_id: t.intakeId, seat_capacity: 20 });
  return { base, batchId: batchId as number };
}
const apply = async (to: { base: string; batchId: number }, admin: string, studentId: number) =>
  (await t.ok('POST', `${to.base}/admissions`, admin, { student_id: studentId, batch_id: to.batchId, application_date: '2025-08-20', admission_mode: 'MERIT', seat_category_id: t.categoryId, medical_fit_on: '2025-08-20' })).admissionId as number;
async function approved(to: { base: string; batchId: number }, admin: string, studentId: number) {
  const admissionId = await apply(to, admin, studentId);
  await t.ok('POST', `${to.base}/admissions/${admissionId}/submit`, admin);
  await t.ok('POST', `${to.base}/admissions/${admissionId}/approve`, admin, { admission_date: '2025-08-20', missing_documents_reason: 'Originals seen' });
  return admissionId;
}

describe('transfer to another ITI', () => {
  it('needs all dues paid and is possible up to the 25th week of the training year', async () => {
    const c = await t.makeClass(0);
    const { feeHeadId } = await t.ok('POST', `/orgs/${c.orgId}/fee-heads`, c.admin, { head_code: 'TUITION', head_name: 'Tuition fee' });
    const { feeStructureId } = await t.ok('POST', `/orgs/${c.orgId}/fee-structures`, c.admin, { institute_id: c.instId, cts_trade_id: w.m.trade2y, structure_code: 'S1', structure_name: 'Structure', effective_from: '2025-08-01', items: [{ fee_head_id: feeHeadId, course_year: 1, amount: 1000 }] });
    await t.ok('POST', `/orgs/${c.orgId}/fee-structures/${feeStructureId}/activate`, c.admin);
    await c.enroll(1);
    const other = await secondIti(c);
    const target = await approved(other, c.admin, await studentOf(c));
    const url = `${c.base}/enrollments/${c.enrollmentIds[0]}/transfer`;
    const transfer = (extra: object = {}) => w.inject('POST', url, c.admin, { to_admission_id: target, ...extra });
    const starts = (offset: number) => app.db.updateTable('batch_course_years').set({ training_start_date: day(offset), expected_end_date: day(offset + 364) }).where('institute_id', '=', c.instId).execute();
    await starts(-10);

    // An order moves the dates, never the dues.
    expect((await transfer({ exception_order_reference: 'DGT/1' })).json().error).toMatchObject({ code: 'DUES_PENDING', details: { balance: '1000.00' } });
    const account = await app.db.selectFrom('student_fee_accounts').select('id').where('institute_id', '=', c.instId).executeTakeFirstOrThrow();
    await t.ok('POST', `${c.base}/fee-payments`, c.accountant, { student_fee_account_id: Number(account.id), amount: 1000, payment_method: 'UPI', reference_number: 'U1', idempotency_key: 'transfer-1' });

    await starts(-175);
    expect((await transfer()).json().error).toMatchObject({ code: 'TRANSFER_TOO_LATE', details: { week: 26, last_week: 25 } });
    await starts(-174);
    await app.db.updateTable('academic_intakes').set({ no_transfer_from: '2025-08-20' }).where('id', '=', t.intakeId).execute();
    try {
      expect(code(await transfer())).toBe('TRANSFER_NOT_ALLOWED');
    } finally {
      await app.db.updateTable('academic_intakes').set({ no_transfer_from: null }).where('id', '=', t.intakeId).execute();
    }
    const done = await transfer();
    expect(done.statusCode, done.body).toBe(200);
  });
});

describe('admission in the receiving ITI', () => {
  it('may be dated after the closing date only for a transfer, and the PRN moves on', async () => {
    const c = await t.makeClass(2);
    const prn = `PRN${uniq()}`;
    for (const [i, prn_issued] of [prn, `${prn}B`].entries()) await t.ok('POST', `${c.base}/enrollments/${c.enrollmentIds[i]}/verification`, c.admin, { method: 'AADHAAR', status: 'VERIFIED', consent_collected_at: '2025-09-01', prn_issued });
    const other = await secondIti(c);
    const late = async (studentId: number) => {
      const { admissionId } = await t.ok('POST', `${other.base}/admissions`, c.admin, { student_id: studentId, batch_id: other.batchId, application_date: '2025-11-10', admission_mode: 'MERIT', seat_category_id: t.categoryId, medical_fit_on: '2025-11-10' });
      await t.ok('POST', `${other.base}/admissions/${admissionId}/submit`, c.admin);
      await t.ok('POST', `${other.base}/admissions/${admissionId}/approve`, c.admin, { admission_date: '2025-11-12', missing_documents_reason: 'Originals seen' });
      return admissionId as number;
    };
    const target = await late(await studentOf(c));
    const moved = await t.ok('POST', `${c.base}/enrollments/${c.enrollmentIds[0]}/transfer`, c.admin, { to_admission_id: target, exception_order_reference: 'DGT/2' });
    await app.db.updateTable('academic_intakes').set({ prn_cutoff_date: '2025-10-31' }).where('id', '=', t.intakeId).execute();
    try {
      await runPrnCutoff(app.db);
    } finally {
      await app.db.updateTable('academic_intakes').set({ prn_cutoff_date: null }).where('id', '=', t.intakeId).execute();
    }
    expect((await t.ok('GET', `${other.base}/enrollments/${moved.enrollmentId}`, c.admin)).enrollment).toMatchObject({ status: 'ACTIVE', prn });
    expect((await t.ok('GET', `${c.base}/enrollments/${c.enrollmentIds[0]}`, c.admin)).enrollment).toMatchObject({ status: 'TRANSFERRED_OUT', prn });

    // Someone who left the first ITI cannot use such an admission as a late admission.
    const second = await studentOf(c, 1);
    const unused = await late(second);
    await t.ok('POST', `${c.base}/enrollments/${c.enrollmentIds[1]}/withdraw`, c.admin, { reason: 'Moved away' });
    expect(code(await w.inject('POST', `${other.base}/enrollments`, c.admin, { admission_id: unused }))).toBe('TRANSFER_NEEDED');
    const { admissionId } = await t.ok('POST', `${other.base}/admissions`, c.admin, { student_id: second, batch_id: other.batchId, application_date: '2025-11-10', admission_mode: 'MERIT', seat_category_id: t.categoryId });
    expect(code(await w.inject('POST', `${other.base}/admissions/${admissionId}/submit`, c.admin))).toBe('OUTSIDE_INTAKE_WINDOW');
  });
});

describe('admission of an NTC holder', () => {
  it('is refused in the same trade and possible in another', async () => {
    const c = await t.makeClass(1);
    const studentId = await studentOf(c);
    await app.db.insertInto('certificate_issuing_authorities').ignore().values({ code: 'TEST', name: 'Test authority', authority_type: 'OTHER' }).execute();
    await app.db.insertInto('student_certificates').values({ organization_id: c.orgId, institute_id: c.instId, enrollment_id: c.enrollmentIds[0]!, certificate_type: 'NTC', certificate_number: `N-${c.instId}`, issue_date: '2026-10-01', status: 'RECEIVED', created_by: 1, issuing_authority_id: Number((await app.db.selectFrom('certificate_issuing_authorities').select('id').where('code', '=', 'TEST').executeTakeFirstOrThrow()).id) }).execute();
    await app.db.updateTable('enrollments').set({ status: 'WITHDRAWN', ended_at: new Date(), ended_by: 1, ended_reason: 'Done' }).where('id', '=', c.enrollmentIds[0]!).execute();
    const same = await secondIti(c);
    const admissionId = await apply(same, c.admin, studentId);
    expect((await w.inject('POST', `${same.base}/admissions/${admissionId}/submit`, c.admin)).json().error).toMatchObject({ code: 'TRADE_ALREADY_CERTIFIED', details: { certificate_number: `N-${c.instId}` } });
    await app.db.insertInto('cts_trades').ignore().values({ dgt_trade_code: 'WELD1', name: 'Welder', trade_type: 'ENGINEERING', duration_months: 12, min_qualification: '8TH', seats_per_unit: 20 }).execute();
    const welder = Number((await app.db.selectFrom('cts_trades').select('id').where('dgt_trade_code', '=', 'WELD1').executeTakeFirstOrThrow()).id);
    const another = await unitAndBatch(same.base, c.admin, welder, { code: 'S2', name: 'Second', start_time: '14:00', end_time: '20:00' });
    expect(await approved(another, c.admin, studentId)).toBeGreaterThan(0);
  });
});

describe('reservation', () => {
  it('splits seats so that they add up', () => {
    const bihar = [40, 18, 16, 12, 10, 3, 1];
    expect(splitSeats(20, bihar)).toEqual([8, 4, 3, 2, 2, 1, 0]);
    expect(splitSeats(100, bihar)).toEqual(bihar);
    for (let n = 0; n <= 120; n++) expect(splitSeats(n, bihar).reduce((a, b) => a + b, 0)).toBe(n);
  });

  it('keeps percentages that add up to 100 and shows the seats taken in each category', async () => {
    const c = await t.makeClass(2);
    const url = `/platform/reservation-rules?state_id=${w.m.stateId}&admission_year=2025`;
    const list = await t.ok('GET', url, w.platformToken);
    expect(list.categories[0].percentage).toBeNull();
    const [first, second] = list.categories.filter((x: { id: number }) => x.id !== t.categoryId) as { id: number }[];
    const save = (shares: [number, number][], token = w.platformToken) => w.inject('PUT', '/platform/reservation-rules', token, {
      state_id: w.m.stateId, admission_year: 2025, source_reference: 'Test prospectus', categories: shares.map(([reservation_category_id, percentage]) => ({ reservation_category_id, percentage })), quotas: [{ horizontal_quota_id: list.quotas[0].id, percentage: 5 }],
    });
    expect((await save([[t.categoryId, 100]], c.admin)).statusCode).toBe(403);
    expect(code(await save([[t.categoryId, 60], [first!.id, 39.99]]))).toBe('RESERVATION_TOTAL');
    expect(code(await save([[t.categoryId, 50], [t.categoryId, 50]]))).toBe('DUPLICATE_CATEGORY');
    expect(code(await save([[t.categoryId, 50], [999_999, 50]]))).toBe('UNKNOWN_CATEGORY');
    const seats = () => t.ok('GET', `${c.base}/seat-reservation?session_id=${t.sessionId}`, c.principal);
    try {
      expect(await seats()).toMatchObject({ rules_known: false, trades: [{ seats: 20, taken: 2, categories: [] }] });
      expect((await save([[t.categoryId, 5], [first!.id, 45], [second!.id, 50]])).statusCode).toBe(200);
      const [trade] = (await seats()).trades;
      expect(trade.categories.find((x: { id: number }) => x.id === t.categoryId)).toMatchObject({ seats: 1, taken: 2, percentage: 5 });
      expect(trade.quotas).toMatchObject([{ seats: 1, taken: 0 }]);
    } finally {
      await app.db.deleteFrom('state_reservation_rules').where('state_id', '=', w.m.stateId).where('admission_year', '=', 2025).execute();
    }
  });
});
