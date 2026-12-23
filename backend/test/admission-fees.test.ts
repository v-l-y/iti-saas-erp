import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runPrnCutoff } from '../src/workers/prn-cutoff.js';
import { normativeLimitCents } from '../src/services/fees.js';
import { makeWorld, uniq } from './helpers.js';

type World = Awaited<ReturnType<typeof makeWorld>>;
type Staff = { token: string; userId: number };

let w: World;
let app: FastifyInstance;
let sessionId: number;
let intakeId: number;
let categoryId: number;
let mobileSeq = 0;

const PDF = Buffer.from('%PDF-1.4 hello');
const ADMISSION_DATE = '2026-08-20';

beforeAll(async () => {
  w = await makeWorld();
  app = w.app;
  const session = await app.db.insertInto('academic_sessions').values({ session_year: 2026, session_code: 'T2026', label: '2026-28' }).executeTakeFirstOrThrow();
  sessionId = Number(session.insertId);
  const intake = await app.db.insertInto('academic_intakes').values({
    academic_session_id: sessionId, training_pattern: 'REGULAR', admission_start_date: '2026-06-01', admission_end_date: '2026-10-15',
    training_start_date: '2026-09-01', training_period_end_date: '2027-08-31', age_cutoff_date: '2026-08-17',
    source_order_reference: 'Test order', status: 'ACTIVE',
  }).executeTakeFirstOrThrow();
  intakeId = Number(intake.insertId);
  const category = await app.db.selectFrom('reservation_categories').select('id').where('state_id', '=', w.m.stateId).where('code', '=', 'UR').executeTakeFirstOrThrow();
  categoryId = Number(category.id);
});
afterAll(async () => { await app?.close(); });

async function ok(method: string, url: string, token: string, payload?: unknown) {
  const res = await w.inject(method, url, token, payload);
  if (res.statusCode >= 300) throw new Error(`${method} ${url} -> ${res.statusCode} ${res.body}`);
  return res.json();
}

/** An institute with an Electrician unit, a batch of `seats`, and clerk / principal / accountant accounts. */
async function makeInstitute(orgId: number, admin: string, seats = 5, ownership: 'GOVT' | 'PRIVATE' = 'GOVT') {
  const inst = await ok('POST', `/orgs/${orgId}/institutes`, admin, { ...w.institutePayload(), ownership });
  const instId = inst.instituteId as number;
  const base = `/orgs/${orgId}/institutes/${instId}`;
  const { shiftId } = await ok('POST', `${base}/shifts`, admin, { code: 'S1', name: 'First', start_time: '08:00', end_time: '14:00' });
  const unit = await ok('POST', `${base}/trade-units`, admin, {
    cts_trade_id: w.m.trade2y, shift_id: shiftId, sidh_shift_no: 1, unit_no: 1, affiliation_body: 'NCVT', training_mode: 'REGULAR', sanctioned_seats: 20,
  });
  await ok('PUT', `${base}/seat-matrix`, admin, { academic_session_id: sessionId, rows: [{ trade_unit_id: unit.tradeUnitId, seats_in_matrix: seats, mapped_instructors: 1 }] });
  const { batchId } = await ok('POST', `${base}/batches`, admin, { trade_unit_id: unit.tradeUnitId, academic_intake_id: intakeId, seat_capacity: seats });
  return { instId, base, batchId: batchId as number, unitId: unit.tradeUnitId as number };
}

async function makeSchool(seats = 5) {
  const { orgId, token: admin } = await w.onboard('TRIAL');
  const inst = await makeInstitute(orgId, admin, seats);
  const clerk: Staff = await w.inviteAndAccept(orgId, admin, 'CLERK', inst.instId);
  const principal: Staff = await w.inviteAndAccept(orgId, admin, 'PRINCIPAL', inst.instId);
  const accountant: Staff = await w.inviteAndAccept(orgId, admin, 'ACCOUNTANT', inst.instId);
  return { orgId, admin, ...inst, clerk, principal, accountant };
}
type School = Awaited<ReturnType<typeof makeSchool>>;

const studentPayload = (instId: number, extra: object = {}) => ({
  home_institute_id: instId, full_name: `Student ${uniq()}`, father_name: 'Father Name', mother_name: 'Mother Name',
  date_of_birth: '2008-01-15', gender: 'MALE', reservation_category_id: categoryId, sidh_highest_qualification: '10TH',
  mobile: `9${String(100000000 + mobileSeq++)}`, address_line: 'Main Road', village_city: 'Patna',
  district_id: w.m.districtId, state_id: w.m.stateId, pin_code: '800001', ...extra,
});

async function addStudent(s: { orgId: number; instId: number; admin: string }, extra: object = {}) {
  return (await ok('POST', `/orgs/${s.orgId}/students`, s.admin, studentPayload(s.instId, extra))).studentId as number;
}
async function addDraft(s: { orgId: number; base: string; batchId: number; admin: string }, studentId: number, extra: object = {}) {
  return (await ok('POST', `${s.base}/admissions`, s.admin, {
    student_id: studentId, batch_id: s.batchId, application_date: ADMISSION_DATE, admission_mode: 'MERIT', seat_category_id: categoryId, medical_fit_on: ADMISSION_DATE, ...extra,
  })).admissionId as number;
}
async function addApproved(s: { orgId: number; base: string; batchId: number; instId: number; admin: string }, studentId?: number) {
  const sid = studentId ?? await addStudent(s);
  const admissionId = await addDraft(s, sid);
  await ok('POST', `${s.base}/admissions/${admissionId}/submit`, s.admin);
  await ok('POST', `${s.base}/admissions/${admissionId}/approve`, s.admin, { admission_date: ADMISSION_DATE, missing_documents_reason: 'Originals seen' });
  return { studentId: sid, admissionId };
}

/** Active structure: tuition 5000 + caution 1000 in year 1, tuition 4000 in year 2. */
async function addStructure(s: { orgId: number; base: string; admin: string }) {
  const head = async (code: string, is_refundable = false) => (await ok('POST', `/orgs/${s.orgId}/fee-heads`, s.admin, { head_code: `${code}${uniq()}`, head_name: code, is_refundable })).feeHeadId as number;
  const tuition = await head('TUI');
  const caution = await head('CAU', true);
  const created = await ok('POST', `${s.base}/fee-structures`, s.admin, {
    cts_trade_id: w.m.trade2y, structure_code: 'ELEC', structure_name: 'Electrician fee', effective_from: '2026-04-01',
    items: [{ fee_head_id: tuition, course_year: 1, amount: 5000 }, { fee_head_id: caution, course_year: 1, amount: 1000 }, { fee_head_id: tuition, course_year: 2, amount: 4000 }],
  });
  await ok('POST', `${s.base}/fee-structures/${created.feeStructureId}/activate`, s.admin);
  return { tuition, caution };
}
async function enroll(s: School) {
  const a = await addApproved(s);
  const e = await ok('POST', `${s.base}/enrollments`, s.admin, { admission_id: a.admissionId });
  return { ...a, enrollmentId: e.enrollmentId as number, accountId: e.feeAccountId as number };
}
const account = (s: School, accountId: number) => ok('GET', `${s.base}/fee-accounts/${accountId}`, s.accountant.token);
const pay = (s: School, accountId: number, amount: number, extra: object = {}) =>
  w.inject('POST', `${s.base}/fee-payments`, s.accountant.token, {
    student_fee_account_id: accountId, amount, payment_method: 'UPI', reference_number: `U${uniq()}`, idempotency_key: uniq(), ...extra,
  });

describe('admission workflow', () => {
  it('runs draft → submitted → approved → enrolled → active, with history and roles enforced', async () => {
    const s = await makeSchool();
    const studentId = (await ok('POST', `/orgs/${s.orgId}/students`, s.clerk.token, studentPayload(s.instId))).studentId as number;
    const draft = await ok('POST', `${s.base}/admissions`, s.clerk.token, {
      student_id: studentId, batch_id: s.batchId, application_date: ADMISSION_DATE, admission_mode: 'MERIT', seat_category_id: categoryId,
    });
    const url = `${s.base}/admissions/${draft.admissionId}`;
    await ok('POST', `${url}/submit`, s.clerk.token);
    expect((await w.inject('POST', `${url}/approve`, s.clerk.token, {})).statusCode).toBe(403);

    const noMedical = await w.inject('POST', `${url}/approve`, s.principal.token, { admission_date: ADMISSION_DATE });
    expect(noMedical.json().error.code).toBe('MEDICAL_FITNESS_REQUIRED');
    await ok('POST', `${url}/approve`, s.principal.token, { admission_date: ADMISSION_DATE, medical_fit_on: ADMISSION_DATE, missing_documents_reason: 'Originals seen' });

    const e = await ok('POST', `${s.base}/enrollments`, s.clerk.token, { admission_id: draft.admissionId });
    expect(e.feeAccountId).toBeNull();
    const verify = `${s.base}/enrollments/${e.enrollmentId}/verification`;
    expect((await w.inject('POST', verify, s.clerk.token, { method: 'AADHAAR', prn_issued: 'P1' })).json().error.code).toBe('CONSENT_REQUIRED');
    await ok('POST', verify, s.clerk.token, { method: 'AADHAAR', consent_collected_at: ADMISSION_DATE, prn_issued: `PRN${uniq()}` });
    const detail = await ok('GET', `${s.base}/enrollments/${e.enrollmentId}`, s.clerk.token);
    expect(detail.enrollment.status).toBe('ACTIVE');
    const history = (await ok('GET', url, s.clerk.token)).statusHistory.map((h: { to_status: string }) => h.to_status);
    expect(history).toEqual(['APPROVED', 'SUBMITTED', 'DRAFT']);
  });

  it('refuses under-age, under-qualified and out-of-window applications', async () => {
    const s = await makeSchool();
    const submitCode = async (student: object, admission: object = {}) => {
      const id = await addDraft(s, await addStudent(s, student), admission);
      return (await w.inject('POST', `${s.base}/admissions/${id}/submit`, s.clerk.token)).json().error?.code;
    };
    expect(await submitCode({ date_of_birth: '2012-08-18' })).toBe('NOT_ELIGIBLE_AGE');
    expect(await submitCode({ sidh_highest_qualification: '8TH' })).toBe('NOT_ELIGIBLE_QUALIFICATION');
    expect(await submitCode({}, { application_date: '2026-10-16' })).toBe('OUTSIDE_INTAKE_WINDOW');
    expect(await submitCode({}, { application_date: '2026-05-31' })).toBe('OUTSIDE_INTAKE_WINDOW');
  });

  it('keeps organizations and institutes apart', async () => {
    const a = await makeSchool();
    const b = await makeSchool();
    const studentId = await addStudent(a);
    const admissionId = await addDraft(a, studentId);
    expect((await w.inject('GET', `/orgs/${a.orgId}/students/${studentId}`, b.admin)).statusCode).toBe(403);
    expect((await w.inject('GET', `/orgs/${b.orgId}/students/${studentId}`, b.admin)).statusCode).toBe(404);
    expect((await w.inject('GET', `${b.base}/admissions/${admissionId}`, b.admin)).statusCode).toBe(404);
    expect((await w.inject('POST', `${b.base}/admissions`, b.admin, {
      student_id: studentId, batch_id: b.batchId, admission_mode: 'MERIT', seat_category_id: categoryId,
    })).statusCode).toBe(404);
  });

  it('never fills more seats than the batch has, even for simultaneous submissions', async () => {
    const s = await makeSchool(2);
    const ids: number[] = [];
    for (let i = 0; i < 6; i++) ids.push(await addDraft(s, await addStudent(s)));
    const results = await Promise.all(ids.map((id) => w.inject('POST', `${s.base}/admissions/${id}/submit`, s.clerk.token)));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(2);
    expect(results.filter((r) => r.statusCode === 409).every((r) => r.json().error.code === 'SEATS_FULL')).toBe(true);
  });

  it('withdrawal releases the seat for the next applicant', async () => {
    const s = await makeSchool(1);
    const first = await enroll(s);
    const waiting = await addDraft(s, await addStudent(s));
    expect((await w.inject('POST', `${s.base}/admissions/${waiting}/submit`, s.clerk.token)).json().error.code).toBe('SEATS_FULL');
    await ok('POST', `${s.base}/enrollments/${first.enrollmentId}/withdraw`, s.clerk.token, { reason: 'Moved away' });
    await ok('POST', `${s.base}/admissions/${waiting}/submit`, s.clerk.token);
  });

  it('transfers a Year 2 trainee into Year 2 of the receiving institute', async () => {
    const s = await makeSchool();
    const other = { orgId: s.orgId, admin: s.admin, ...(await makeInstitute(s.orgId, s.admin)) };
    const a = await addApproved(s);
    const e = await ok('POST', `${s.base}/enrollments`, s.admin, { admission_id: a.admissionId, current_course_year: 2 });
    const target = await addApproved(other, a.studentId);
    const moved = await ok('POST', `${s.base}/enrollments/${e.enrollmentId}/transfer`, s.admin, { to_admission_id: target.admissionId, exception_order_reference: 'Keeps this test free of the calendar' });
    const detail = await ok('GET', `${other.base}/enrollments/${moved.enrollmentId}`, s.admin);
    expect(detail.enrollment.transferred_from_enrollment_id).toBe(e.enrollmentId);
    expect(detail.enrollment.current_course_year).toBe(2);
    // The receiving institute's own staff can now open the trainee's record.
    const clerk = await w.inviteAndAccept(s.orgId, s.admin, 'CLERK', other.instId);
    await ok('GET', `/orgs/${s.orgId}/students/${a.studentId}`, clerk.token);
  });

  it('deactivates trainees without a PRN after the cut-off', async () => {
    const s = await makeSchool();
    const e = await enroll(s);
    await app.db.updateTable('academic_intakes').set({ prn_cutoff_date: '2020-01-01' }).where('id', '=', intakeId).execute();
    try {
      expect((await runPrnCutoff(app.db)).deactivated).toBeGreaterThan(0);
    } finally {
      await app.db.updateTable('academic_intakes').set({ prn_cutoff_date: null }).where('id', '=', intakeId).execute();
    }
    expect((await ok('GET', `${s.base}/enrollments/${e.enrollmentId}`, s.admin)).enrollment.status).toBe('DEACTIVATED');
  });

  it('serves a document only through its signed link', async () => {
    const s = await makeSchool();
    const studentId = await addStudent(s);
    const docs = `/orgs/${s.orgId}/students/${studentId}/documents`;
    const { documentId } = await ok('POST', docs, s.clerk.token, { doc_type: 'MARKSHEET', original_name: 'm.pdf', mime_type: 'application/pdf', content_base64: PDF.toString('base64') });
    const link = await ok('GET', `${docs}/${documentId}/url`, s.clerk.token);
    expect((await app.inject({ method: 'GET', url: link.url })).body).toBe(PDF.toString());
    expect((await app.inject({ method: 'GET', url: `${link.url.slice(0, -4)}0000` })).statusCode).toBe(403);
  });

  it('accepts a photo of several MB but not a web page dressed as a PDF', async () => {
    const s = await makeSchool();
    const docs = `/orgs/${s.orgId}/students/${await addStudent(s)}/documents`;
    const upload = (content: Buffer) => w.inject('POST', docs, s.clerk.token, { doc_type: 'OTHER', original_name: 'a.pdf', mime_type: 'application/pdf', content_base64: content.toString('base64') });
    const jpeg = (size: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(size - 3)]);
    const { documentId } = (await upload(jpeg(4 * 1024 * 1024))).json();
    const file = await app.inject({ method: 'GET', url: (await ok('GET', `${docs}/${documentId}/url`, s.clerk.token)).url });
    expect(file.headers).toMatchObject({ 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff' });
    expect((await upload(jpeg(5 * 1024 * 1024 + 1))).json().error.code).toBe('FILE_TOO_LARGE');
    expect((await upload(Buffer.from('<html><script>alert(1)</script>'))).json().error.code).toBe('UNSUPPORTED_FILE_TYPE');
  });

  it('cancels an approved admission that never enrolled and frees its seat', async () => {
    const s = await makeSchool(1);
    const noShow = await addApproved(s);
    const url = `${s.base}/admissions/${noShow.admissionId}/cancel`;
    expect((await w.inject('POST', url, s.clerk.token, { reason: 'Did not join' })).statusCode).toBe(403);
    await ok('POST', url, s.principal.token, { reason: 'Did not join' });
    const next = await addApproved(s);
    await ok('POST', `${s.base}/enrollments`, s.admin, { admission_id: next.admissionId });
    expect((await w.inject('POST', `${s.base}/admissions/${next.admissionId}/cancel`, s.principal.token, { reason: 'Did not join' })).json().error.code).toBe('ADMISSION_ENROLLED');
  });
});

describe('fees', () => {
  it('sets one due date for everyone in the batch who still owes', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const owes = await enroll(s);
    const url = `${s.base}/batches/${s.batchId}/fee-due-date`;
    const body = { next_due_date: '2026-01-31', reason: 'Second instalment' };
    expect((await w.inject('POST', url, s.clerk.token, body)).statusCode).toBe(403);
    expect(await ok('POST', url, s.accountant.token, body)).toEqual({ updated: 1 });
    expect((await account(s, owes.accountId)).account.next_due_date).toBe('2026-01-31');
    expect(await ok('POST', url, s.accountant.token, body)).toEqual({ updated: 0 });
    const list = await ok('GET', `${s.base}/fee-reports/defaulters`, s.accountant.token);
    expect(JSON.stringify(list)).toContain('2026-01-31');
  });

  it('opens the account with Year 1 charges and splits a payment over them with a receipt', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    expect((await account(s, e.accountId)).balance.balance).toBe('6000.00');
    expect((await w.inject('POST', `${s.base}/fee-payments`, s.clerk.token, { student_fee_account_id: e.accountId, amount: 1, payment_method: 'UPI', reference_number: 'x', idempotency_key: uniq() })).statusCode).toBe(403);
    const paid = await pay(s, e.accountId, 5500.5);
    expect(paid.statusCode).toBe(201);
    expect(paid.json().receiptNumber).toMatch(/000001$/);
    const receiptUrl = `${s.base}/fee-payments/${paid.json().paymentId}/receipt`;
    const paper = await ok('GET', receiptUrl, s.accountant.token);
    expect(paper.receipt).toMatchObject({ received_amount: '5500.50', print_count: 0 });
    expect(paper.institute).toMatchObject({ state_name: 'Bihar', organization_name: expect.any(String), mis_code: expect.any(String) });
    expect((await ok('POST', `${receiptUrl}/print`, s.accountant.token)).receipt.print_count).toBe(1);
    const after = await account(s, e.accountId);
    expect(after.balance.balance).toBe('499.50');
    expect(after.charges.map((c: { outstanding_amount: string }) => c.outstanding_amount)).toEqual(['0.00', '499.50']);
  });

  it('posts a repeated idempotency key once, also when sent at the same time', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    const same = { idempotency_key: uniq(), reference_number: 'SAME' };
    const results = await Promise.all([1, 2, 3].map(() => pay(s, e.accountId, 100, same)));
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 200, 201]);
    expect((await pay(s, e.accountId, 200, same)).json().error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect((await account(s, e.accountId)).balance.balance).toBe('5900.00');
  });

  it('never allocates more than a charge when payments arrive together, and numbers have no gaps', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    const results = await Promise.all([1, 2, 3, 4].map(() => pay(s, e.accountId, 2000)));
    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 201, 201]);
    expect(results.map((r) => Number(r.json().receiptNumber.slice(-6))).sort()).toEqual([1, 2, 3, 4]);
    const sums = await app.db.selectFrom('fee_payment_allocations as f').innerJoin('student_fee_charges as c', 'c.id', 'f.student_fee_charge_id')
      .select(({ fn }) => ['c.amount', fn.sum<string>('f.allocated_amount').as('allocated')])
      .where('c.student_fee_account_id', '=', e.accountId).groupBy(['c.id', 'c.amount']).execute();
    for (const row of sums) expect(Number(row.allocated)).toBeLessThanOrEqual(Number(row.amount));
    expect((await account(s, e.accountId)).balance.balance).toBe('-2000.00');
  });

  it('uses money paid in advance for the Year 2 charges', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    expect((await pay(s, e.accountId, 7000)).statusCode).toBe(201);
    await ok('POST', `${s.base}/batches/${s.batchId}/course-years/2/confirm`, s.accountant.token, { training_start_date: '2027-09-01', expected_end_date: '2028-08-31' });
    const after = await account(s, e.accountId);
    expect(after.balance.balance).toBe('3000.00');
    const outstanding = after.charges.reduce((sum: number, c: { outstanding_amount: string }) => sum + Number(c.outstanding_amount), 0);
    expect(outstanding).toBe(3000);
  });

  it('requires an open drawer for cash and balances it on closing', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    const cash = { payment_method: 'CASH', reference_number: null };
    expect((await pay(s, e.accountId, 1000, cash)).json().error.code).toBe('CASH_DRAWER_REQUIRED');
    const { drawerId } = await ok('POST', `${s.base}/cash-drawers`, s.accountant.token, { opening_balance: 200 });
    expect((await pay(s, e.accountId, 1000, cash)).statusCode).toBe(201);
    await ok('POST', `${s.base}/cash-drawers/${drawerId}/movements`, s.accountant.token, { movement_type: 'BANK_DEPOSIT_OUT', amount: 0.5, reason: 'Bank' });
    await ok('POST', `${s.base}/cash-drawers/${drawerId}/movements`, s.accountant.token, { movement_type: 'ADJUSTMENT_IN', amount: 0.5, reason: 'Found' });
    expect((await ok('GET', `${s.base}/cash-drawers/current`, s.accountant.token)).drawer.movements.length).toBeGreaterThanOrEqual(2);
    const close = `${s.base}/cash-drawers/${drawerId}/close`;
    expect((await w.inject('POST', close, s.accountant.token, { actual_closing_balance: 1100 })).json().error.code).toBe('CLOSING_NOTE_REQUIRED');
    expect(await ok('POST', close, s.accountant.token, { actual_closing_balance: 1200 })).toMatchObject({ expected_closing_balance: '1200.00', difference_amount: '0.00' });
  });

  it('applies a waiver only after the principal approves it', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    const waiver = { student_fee_account_id: e.accountId, waiver_type: 'SCHOLARSHIP', amount: 1500, reason: 'State scheme' };
    expect((await w.inject('POST', `${s.base}/fee-waivers`, s.accountant.token, { ...waiver, amount: 6001 })).json().error.code).toBe('WAIVER_EXCEEDS_OUTSTANDING');
    const { feeWaiverId } = await ok('POST', `${s.base}/fee-waivers`, s.accountant.token, waiver);
    const approve = `${s.base}/fee-waivers/${feeWaiverId}/approve`;
    expect((await w.inject('POST', approve, s.accountant.token)).statusCode).toBe(403);
    expect((await account(s, e.accountId)).balance.balance).toBe('6000.00');
    await ok('POST', approve, s.principal.token);
    expect((await account(s, e.accountId)).balance.balance).toBe('4500.00');
    expect((await w.inject('POST', approve, s.principal.token)).json().error.code).toBe('INVALID_STATUS');
  });

  it('reverses a bounced cheque once and voids its receipt', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    const p = (await pay(s, e.accountId, 6000, { payment_method: 'CHEQUE', reference_number: '123456' })).json();
    const { feePaymentReversalId } = await ok('POST', `${s.base}/fee-payment-reversals`, s.accountant.token, { original_payment_id: p.paymentId, reason: 'Cheque bounced' });
    const url = `${s.base}/fee-payment-reversals/${feePaymentReversalId}`;
    expect((await w.inject('POST', `${url}/execute`, s.accountant.token)).json().error.code).toBe('INVALID_STATUS');
    await ok('POST', `${url}/approve`, s.principal.token);
    const runs = await Promise.all([1, 2].map(() => w.inject('POST', `${url}/execute`, s.accountant.token)));
    expect(runs.map((r) => r.statusCode).sort()).toEqual([200, 422]);
    const after = await account(s, e.accountId);
    expect(after.balance.balance).toBe('6000.00');
    expect(after.payments[0]).toMatchObject({ status: 'REVERSED', receipt_status: 'VOID' });
    expect(after.charges.every((c: { amount: string; outstanding_amount: string }) => c.amount === c.outstanding_amount)).toBe(true);
  });

  it('uses other unspent money for the charges a reversed payment had paid', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    const bounced = (await pay(s, e.accountId, 6000)).json();
    await pay(s, e.accountId, 2000);
    const { feePaymentReversalId } = await ok('POST', `${s.base}/fee-payment-reversals`, s.accountant.token, { original_payment_id: bounced.paymentId, reason: 'Transfer failed' });
    await ok('POST', `${s.base}/fee-payment-reversals/${feePaymentReversalId}/approve`, s.principal.token);
    await ok('POST', `${s.base}/fee-payment-reversals/${feePaymentReversalId}/execute`, s.accountant.token);
    const after = await account(s, e.accountId);
    expect(after.balance.balance).toBe('4000.00');
    expect(after.charges.reduce((sum: number, c: { outstanding_amount: string }) => sum + Number(c.outstanding_amount), 0)).toBe(4000);
  });

  it('takes the dues of a trainee who has left, but nothing above them', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    await pay(s, e.accountId, 5000);
    await ok('POST', `${s.base}/enrollments/${e.enrollmentId}/withdraw`, s.admin, { reason: 'Left' });
    expect((await pay(s, e.accountId, 1001)).json().error.code).toBe('PAYMENT_ABOVE_DUES');
    expect((await pay(s, e.accountId, 1000)).statusCode).toBe(201);
    expect((await pay(s, e.accountId, 1)).json().error.code).toBe('ACCOUNT_CLOSED');
  });

  it('puts an early-morning payment on its Indian date', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    // 01:00 on 11 November in India is still 10 November in UTC.
    await pay(s, e.accountId, 100, { payment_date: '2026-11-10T19:30:00Z' });
    const book = async (day: string) => (await ok('GET', `${s.base}/fee-reports/day-book?date_from=${day}&date_to=${day}`, s.accountant.token)).payments.length;
    expect([await book('2026-11-10'), await book('2026-11-11')]).toEqual([0, 1]);
  });

  it('refuses a payment dated tomorrow', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    expect((await pay(s, e.accountId, 100, { payment_date: tomorrow })).json().error.code).toBe('PAYMENT_DATE_IN_FUTURE');
  });

  it('refunds only verified credit, once', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    await pay(s, e.accountId, 6500);
    const refund = { student_fee_account_id: e.accountId, amount: 500, refund_method: 'UPI', reference_number: 'R1', reason: 'Paid twice' };
    expect((await w.inject('POST', `${s.base}/fee-refunds`, s.accountant.token, { ...refund, amount: 501 })).json().error.code).toBe('REFUND_EXCEEDS_CREDIT');
    const ids: number[] = [];
    for (let i = 0; i < 2; i++) {
      const { feeRefundId } = await ok('POST', `${s.base}/fee-refunds`, s.accountant.token, refund);
      await ok('POST', `${s.base}/fee-refunds/${feeRefundId}/approve`, s.principal.token);
      ids.push(feeRefundId);
    }
    const runs = await Promise.all(ids.map((id) => w.inject('POST', `${s.base}/fee-refunds/${id}/pay`, s.accountant.token)));
    expect(runs.map((r) => r.statusCode).sort()).toEqual([200, 422]);
    expect((await account(s, e.accountId)).balance.balance).toBe('0.00');
  });

  it('adds the yearly increase to the normative fee', async () => {
    const dgt = { base_annual_fee: '26000.00', escalation_pct: '5.00', escalation_start_year: 2024, escalation_method: 'SIMPLE' } as const;
    expect([2023, 2024, 2026].map((year) => normativeLimitCents(dgt, undefined, year))).toEqual([2_600_000, 2_730_000, 2_990_000]);
    expect(normativeLimitCents({ ...dgt, escalation_method: 'COMPOUND' }, undefined, 2026)).toBe(3_009_825);
    expect(normativeLimitCents({ ...dgt, escalation_method: 'NOT_SPECIFIED' }, undefined, 2026)).toBe(2_600_000);
    expect(normativeLimitCents(dgt, '28000.00', 2026)).toBe(2_800_000);
    const { token } = await w.onboard('TRIAL');
    const { normativeFees } = await ok('GET', '/masters/normative-fees', token);
    expect(normativeFees[0].limits).toHaveLength(2);
  });

  it('holds a private ITI to the normative fee, also through an organization template', async () => {
    const { orgId, token: admin } = await w.onboard('TRIAL');
    const inst = { orgId, admin, ...(await makeInstitute(orgId, admin, 5, 'PRIVATE')) };
    const { feeHeadId } = await ok('POST', `/orgs/${orgId}/fee-heads`, admin, { head_code: 'TUITION', head_name: 'Tuition' });
    const structure = { cts_trade_id: w.m.trade2y, structure_code: 'HIGH', structure_name: 'High fee', effective_from: '2026-04-01', items: [{ fee_head_id: feeHeadId, course_year: 1, amount: 900000 }] };
    expect((await w.inject('POST', `${inst.base}/fee-structures`, admin, structure)).json().error.code).toBe('NORMATIVE_FEE_EXCEEDED');
    const template = await ok('POST', `/orgs/${orgId}/fee-structures`, admin, structure);
    await ok('POST', `/orgs/${orgId}/fee-structures/${template.feeStructureId}/activate`, admin);
    const a = await addApproved(inst);
    const res = await w.inject('POST', `${inst.base}/enrollments`, admin, { admission_id: a.admissionId });
    expect(res.json().error?.code).toBe('NORMATIVE_FEE_EXCEEDED');
  });
});

describe('refund when a trainee leaves or completes', () => {
  const withdraw = (s: School, enrollmentId: number) => ok('POST', `${s.base}/enrollments/${enrollmentId}/withdraw`, s.clerk.token, { reason: 'Left the ITI' });
  const settle = (s: School, accountId: number, token = s.principal.token) =>
    w.inject('POST', `${s.base}/fee-accounts/${accountId}/settlement`, token, { refund_method: 'UPI' });
  const plan = async (s: School, accountId: number) => (await ok('GET', `${s.base}/fee-accounts/${accountId}/settlement`, s.accountant.token)).settlement;
  const payRefund = (s: School, refundId: number) => w.inject('POST', `${s.base}/fee-refunds/${refundId}/pay`, s.accountant.token, { reference_number: `R${uniq()}` });
  const trainingDates = (s: School, year: number, start: string, end: string) =>
    app.db.updateTable('batch_course_years').set({ training_start_date: start, expected_end_date: end }).where('batch_id', '=', s.batchId).where('course_year', '=', year).execute();
  const outstanding = async (s: School, accountId: number) =>
    (await account(s, accountId)).charges.map((c: { outstanding_amount: string }) => c.outstanding_amount);
  /** An enrolled trainee of a school whose training starts in the future, or started long ago. */
  async function trainee(started: boolean) {
    const s = await makeSchool();
    const heads = await addStructure(s);
    await trainingDates(s, 1, started ? '2020-09-01' : '2099-09-01', started ? '2099-08-31' : '2100-08-31');
    return { s, heads, e: await enroll(s) };
  }

  it('gives everything back when the trainee leaves before training starts', async () => {
    const { s, e } = await trainee(false);
    await pay(s, e.accountId, 5500);
    expect((await settle(s, e.accountId)).json().error.code).toBe('TRAINING_NOT_ENDED');
    await withdraw(s, e.enrollmentId);
    expect(await plan(s, e.accountId)).toMatchObject({ rule: 'FULL', blocked_code: null, refund_amount: '5500.00', due_amount: '0.00' });
    expect((await settle(s, e.accountId, s.accountant.token)).statusCode).toBe(403);

    const settled = await settle(s, e.accountId);
    expect(settled.statusCode).toBe(201);
    expect(settled.json()).toMatchObject({ refund_amount: '5500.00', due_amount: '0.00' });
    expect((await payRefund(s, settled.json().feeRefundId)).statusCode).toBe(200);
    expect((await account(s, e.accountId)).balance.balance).toBe('0.00');
    expect((await settle(s, e.accountId)).json().error.code).toBe('NOTHING_TO_SETTLE');
  });

  it('counts the day training starts as started, in Indian time', async () => {
    const { s, e } = await trainee(false);
    await withdraw(s, e.enrollmentId);
    // 18:29 UTC is still 31 August in India; 18:30 UTC is 1 September.
    const endedAt = (time: string) => app.db.updateTable('enrollments').set({ ended_at: new Date(time) }).where('id', '=', e.enrollmentId).execute();
    await endedAt('2099-08-31T18:29:00Z');
    expect((await plan(s, e.accountId)).rule).toBe('FULL');
    await endedAt('2099-08-31T18:30:00Z');
    expect((await plan(s, e.accountId)).rule).toBe('REFUNDABLE_HEADS');
  });

  it('gives back only the caution money after training has started', async () => {
    const { s, e } = await trainee(true);
    await pay(s, e.accountId, 6000);
    await withdraw(s, e.enrollmentId);
    const settled = (await settle(s, e.accountId)).json();
    expect(settled).toMatchObject({ refund_amount: '1000.00', due_amount: '0.00' });
    await payRefund(s, settled.feeRefundId);
    expect((await account(s, e.accountId)).balance.balance).toBe('0.00');
    expect(await outstanding(s, e.accountId)).toEqual(['0.00', '0.00']);
  });

  it('takes unpaid dues out of the caution money', async () => {
    const { s, e } = await trainee(true);
    const cautionCharge = (await account(s, e.accountId)).charges[1];
    // Caution money is paid in full, tuition only 4300 of 5000.
    await pay(s, e.accountId, 5300, { allocations: [{ charge_id: cautionCharge.id, amount: 1000 }] });
    expect(await outstanding(s, e.accountId)).toEqual(['700.00', '0.00']);
    await withdraw(s, e.enrollmentId);
    const settled = (await settle(s, e.accountId)).json();
    expect(settled).toMatchObject({ refund_amount: '300.00', due_amount: '0.00' });
    expect(await outstanding(s, e.accountId)).toEqual(['0.00', '0.00']);
    await payRefund(s, settled.feeRefundId);
    expect((await account(s, e.accountId)).balance.balance).toBe('0.00');
  });

  it('refunds nothing when the dues are larger than the caution money', async () => {
    const { s, e } = await trainee(true);
    await pay(s, e.accountId, 2000);
    await withdraw(s, e.enrollmentId);
    expect((await settle(s, e.accountId)).json()).toEqual({ feeRefundId: null, refund_amount: '0.00', due_amount: '3000.00' });
    expect((await account(s, e.accountId)).balance.balance).toBe('3000.00');
    expect(await outstanding(s, e.accountId)).toEqual(['3000.00', '0.00']);
  });

  it('never pays out a waived amount', async () => {
    const { s, e } = await trainee(false);
    const { feeWaiverId } = await ok('POST', `${s.base}/fee-waivers`, s.accountant.token, { student_fee_account_id: e.accountId, waiver_type: 'SCHOLARSHIP', amount: 1500, reason: 'State scheme' });
    await ok('POST', `${s.base}/fee-waivers/${feeWaiverId}/approve`, s.principal.token);
    await pay(s, e.accountId, 4500);
    await withdraw(s, e.enrollmentId);
    expect((await settle(s, e.accountId)).json().refund_amount).toBe('4500.00');
  });

  it('settles once when pressed twice, and again only after the refund is cancelled', async () => {
    const { s, e } = await trainee(true);
    await pay(s, e.accountId, 6000);
    await withdraw(s, e.enrollmentId);
    const results = await Promise.all([1, 2, 3].map(() => settle(s, e.accountId)));
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 422, 422]);
    const refundId = results.find((r) => r.statusCode === 201)!.json().feeRefundId as number;
    expect((await settle(s, e.accountId)).json().error.code).toBe('OPEN_REFUND_EXISTS');
    await ok('POST', `${s.base}/fee-refunds/${refundId}/cancel`, s.accountant.token);
    expect((await settle(s, e.accountId)).json().refund_amount).toBe('1000.00');
  });

  it('returns caution money to a trainee whose training period is over', async () => {
    const { s, e } = await trainee(true);
    await pay(s, e.accountId, 6000);
    await ok('POST', `${s.base}/enrollments/${e.enrollmentId}/verification`, s.clerk.token, { method: 'AADHAAR', consent_collected_at: ADMISSION_DATE, prn_issued: `PRN${uniq()}` });
    expect((await plan(s, e.accountId)).blocked_code).toBe('TRAINING_NOT_ENDED'); // Year 2 has no dates yet
    await trainingDates(s, 2, '2021-09-01', '2022-08-31');
    expect(await plan(s, e.accountId)).toMatchObject({ rule: 'REFUNDABLE_HEADS', blocked_code: null, refund_amount: '1000.00' });
  });

  it('lets the accountant request a refund of extra money on a closed account', async () => {
    const { s, e } = await trainee(true);
    await pay(s, e.accountId, 6500);
    await withdraw(s, e.enrollmentId);
    const refund = { student_fee_account_id: e.accountId, amount: 500, refund_method: 'UPI', reason: 'Paid extra' };
    expect((await w.inject('POST', `${s.base}/fee-refunds`, s.accountant.token, { ...refund, amount: 501 })).json().error.code).toBe('REFUND_EXCEEDS_CREDIT');
    expect((await w.inject('POST', `${s.base}/fee-refunds`, s.accountant.token, refund)).statusCode).toBe(201);
  });
});

describe('review fixes of 23 December 2026', () => {
  const code = (res: { json: () => { error?: { code: string } } }) => res.json().error?.code;
  const openDrawer = (s: School) => ok('POST', `${s.base}/cash-drawers`, s.accountant.token, { opening_balance: 0 });
  const payCash = async (s: School, accountId: number, amount: number) => (await pay(s, accountId, amount, { payment_method: 'CASH', reference_number: undefined })).json().paymentId as number;
  async function refund(s: School, accountId: number, amount: number) {
    const { feeRefundId } = await ok('POST', `${s.base}/fee-refunds`, s.accountant.token, { student_fee_account_id: accountId, amount, refund_method: 'CASH', reason: 'Paid too much' });
    await ok('POST', `${s.base}/fee-refunds/${feeRefundId}/approve`, s.principal.token);
    await ok('POST', `${s.base}/fee-refunds/${feeRefundId}/pay`, s.accountant.token);
  }

  it('does not hand the same cash back twice', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const [e, other] = [await enroll(s), await enroll(s)];
    await openDrawer(s);
    const paymentId = await payCash(s, e.accountId, 10000);
    await payCash(s, other.accountId, 6000);
    const reversal = async (id: number) => w.inject('POST', `${s.base}/fee-payment-reversals`, s.accountant.token, { original_payment_id: id, reason: 'Wrong entry' });
    const { feePaymentReversalId } = (await reversal(paymentId)).json();
    await ok('POST', `${s.base}/fee-payment-reversals/${feePaymentReversalId}/approve`, s.principal.token);
    await refund(s, e.accountId, 4000);
    // Approved before the refund was paid, so the check has to hold at the payout as well.
    expect(code(await w.inject('POST', `${s.base}/fee-payment-reversals/${feePaymentReversalId}/execute`, s.accountant.token))).toBe('PAYMENT_ALREADY_REFUNDED');
    await ok('POST', `${s.base}/fee-payment-reversals/${feePaymentReversalId}/cancel`, s.accountant.token);
    expect(code(await reversal(paymentId))).toBe('PAYMENT_ALREADY_REFUNDED');
    expect((await ok('GET', `${s.base}/cash-drawers/current`, s.accountant.token)).drawer.expected_closing_balance).toBe('12000.00');
  });

  it('still reverses a bounced cheque after a refund', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const [e, other] = [await enroll(s), await enroll(s)];
    await openDrawer(s);
    await payCash(s, other.accountId, 6000);
    const cheque = (await pay(s, e.accountId, 7000, { payment_method: 'CHEQUE' })).json().paymentId as number;
    await refund(s, e.accountId, 1000);
    const { feePaymentReversalId } = await ok('POST', `${s.base}/fee-payment-reversals`, s.accountant.token, { original_payment_id: cheque, reason: 'Cheque bounced' });
    await ok('POST', `${s.base}/fee-payment-reversals/${feePaymentReversalId}/approve`, s.principal.token);
    await ok('POST', `${s.base}/fee-payment-reversals/${feePaymentReversalId}/execute`, s.accountant.token);
    expect((await account(s, e.accountId)).balance.balance).toBe('7000.00');
  });

  it('needs a second person to approve a request, and to pay out a settlement', async () => {
    const s = await makeSchool();
    const { tuition } = await addStructure(s);
    const e = await enroll(s);
    const P = s.principal.token;
    const refuse = async (path: string, id: number) => expect(code(await w.inject('POST', `${s.base}/${path}/${id}/approve`, P, {})), path).toBe('SELF_APPROVAL');

    const { feeWaiverId } = await ok('POST', `${s.base}/fee-waivers`, P, { student_fee_account_id: e.accountId, waiver_type: 'OTHER', amount: 100, reason: 'Hardship' });
    await refuse('fee-waivers', feeWaiverId);
    await ok('POST', `${s.base}/fee-waivers/${feeWaiverId}/approve`, s.admin);
    const chargeId = (await account(s, e.accountId)).charges[0].id;
    await refuse('fee-adjustments', (await ok('POST', `${s.base}/fee-adjustments`, P, { student_fee_charge_id: chargeId, adjustment_type: 'CREDIT', amount: 10, reason: 'Rounding' })).feeAdjustmentId);
    const { paymentId } = (await pay(s, e.accountId, 7000)).json();
    await refuse('fee-refunds', (await ok('POST', `${s.base}/fee-refunds`, P, { student_fee_account_id: e.accountId, amount: 10, refund_method: 'UPI', reason: 'Extra' })).feeRefundId);
    await refuse('fee-payment-reversals', (await ok('POST', `${s.base}/fee-payment-reversals`, P, { original_payment_id: paymentId, reason: 'Wrong entry' })).feePaymentReversalId);

    const left = await enroll(s);
    await pay(s, left.accountId, 6000);
    await ok('POST', `${s.base}/enrollments/${left.enrollmentId}/withdraw`, P, { reason: 'Moved away' });
    const { feeRefundId } = await ok('POST', `${s.base}/fee-accounts/${left.accountId}/settlement`, P, { refund_method: 'UPI' });
    const payout = (token: string) => w.inject('POST', `${s.base}/fee-refunds/${feeRefundId}/pay`, token, { reference_number: 'U1' });
    expect(code(await payout(P))).toBe('SELF_APPROVAL');
    expect((await payout(s.accountant.token)).statusCode).toBe(200);
    expect(tuition).toBeGreaterThan(0);
  });

  it('does not charge Year 1 to a trainee who joined in Year 2', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const first = await enroll(s);
    const a = await addApproved(s);
    const joined = await ok('POST', `${s.base}/enrollments`, s.admin, { admission_id: a.admissionId, current_course_year: 2 });
    const confirm = await ok('POST', `${s.base}/batches/${s.batchId}/course-years/1/confirm`, s.accountant.token, { training_start_date: '2026-09-01', expected_end_date: '2027-08-30' });
    expect(confirm.postedCharges).toBe(0);
    expect((await account(s, joined.feeAccountId)).balance.balance).toBe('4000.00');
    expect((await account(s, first.accountId)).balance.balance).toBe('6000.00');
  });

  it('frees the seat of a trainee deactivated at the PRN cut-off, keeping the date training ended', async () => {
    const s = await makeSchool(1);
    const e = await enroll(s);
    const endedAt = new Date('2026-08-25T06:00:00Z');
    await app.db.updateTable('enrollments').set({ status: 'DEACTIVATED', ended_at: endedAt, ended_by: s.clerk.userId, ended_reason: 'No PRN' }).where('id', '=', e.enrollmentId).execute();
    await ok('POST', `${s.base}/enrollments/${e.enrollmentId}/withdraw`, s.clerk.token, { reason: 'Did not verify' });
    const row = await app.db.selectFrom('enrollments').select(['status', 'ended_at']).where('id', '=', e.enrollmentId).executeTakeFirstOrThrow();
    expect([row.status, new Date(row.ended_at!).toISOString()]).toEqual(['WITHDRAWN', endedAt.toISOString()]);
    await ok('POST', `${s.base}/admissions/${await addDraft(s, await addStudent(s))}/submit`, s.clerk.token);
  });

  it("does not show another institute's trainee through a draft admission", async () => {
    const s = await makeSchool();
    const other = await makeInstitute(s.orgId, s.admin);
    const clerk: Staff = await w.inviteAndAccept(s.orgId, s.admin, 'CLERK', other.instId);
    const studentId = await addStudent(s);
    const body = { student_id: studentId, batch_id: other.batchId, application_date: ADMISSION_DATE, admission_mode: 'MERIT', seat_category_id: categoryId };
    expect(code(await w.inject('POST', `${other.base}/admissions`, clerk.token, body))).toBe('STUDENT_IN_OTHER_INSTITUTE');
    await ok('POST', `${other.base}/admissions`, s.admin, body);
  });

  it('accepts the ITICAT roll number of a cancelled admission again, but not of an open one', async () => {
    const s = await makeSchool();
    const studentId = await addStudent(s);
    const iticat = { admission_mode: 'ITICAT', iticat_roll_number: 'R100', counselling_round: 'ONLINE', seat_pool: 'OPEN' };
    const first = await addDraft(s, studentId, iticat);
    const again = () => w.inject('POST', `${s.base}/admissions`, s.clerk.token, { student_id: studentId, batch_id: s.batchId, application_date: ADMISSION_DATE, seat_category_id: categoryId, ...iticat });
    const refused = await again();
    expect([refused.statusCode, refused.json().error.details.key]).toEqual([409, 'uq_iticat_roll']);
    await ok('POST', `${s.base}/admissions/${first}/cancel`, s.admin, { reason: 'Wrong trade' });
    expect((await again()).statusCode).toBe(201);
  });

  it('opens a document whose file name is in Hindi', async () => {
    const s = await makeSchool();
    const studentId = await addStudent(s);
    const name = 'जाति प्रमाण पत्र (1).pdf';
    const { documentId } = await ok('POST', `/orgs/${s.orgId}/students/${studentId}/documents`, s.clerk.token, { doc_type: 'CASTE', original_name: name, mime_type: 'application/pdf', content_base64: PDF.toString('base64') });
    const { url } = await ok('GET', `/orgs/${s.orgId}/students/${studentId}/documents/${documentId}/url`, s.clerk.token);
    const file = await w.inject('GET', url, null);
    expect(file.statusCode).toBe(200);
    expect(decodeURIComponent(String(file.headers['content-disposition']).split("filename*=UTF-8''")[1]!)).toBe(name);
  });

  it('checks a corrected birth date and qualification against the open admission', async () => {
    const s = await makeSchool();
    const { studentId } = await addApproved(s);
    const patch = (body: object) => w.inject('PATCH', `/orgs/${s.orgId}/students/${studentId}`, s.clerk.token, body);
    expect(code(await patch({ date_of_birth: '2016-01-01' }))).toBe('NOT_ELIGIBLE_AGE');
    expect(code(await patch({ sidh_highest_qualification: '8TH' }))).toBe('NOT_ELIGIBLE_QUALIFICATION');
    expect((await patch({ date_of_birth: '2008-02-15', full_name: 'Corrected Name' })).statusCode).toBe(200);
  });

  it('counts charges added by hand towards the normative fee of a private ITI', async () => {
    const { orgId, token: admin } = await w.onboard('TRIAL');
    const s = { orgId, admin, ...(await makeInstitute(orgId, admin, 5, 'PRIVATE')) } as unknown as School;
    const { tuition } = await addStructure(s); // 6000 of the limit
    const a = await addApproved(s);
    const { feeAccountId } = await ok('POST', `${s.base}/enrollments`, admin, { admission_id: a.admissionId });
    const left = 29900 - 6000; // 26000 and three yearly increases of 5% of it, for 2026
    const charge = (amount: number, charge_type = 'MISC') => w.inject('POST', `${s.base}/fee-accounts/${feeAccountId}/charges`, admin, { fee_head_id: tuition, charge_type, amount, description: 'Development' });
    expect(code(await charge(left + 0.01))).toBe('NORMATIVE_FEE_EXCEEDED');
    const full = await charge(left);
    expect(full.statusCode).toBe(201);
    expect((await charge(50, 'LATE_FINE')).statusCode).toBe(201);
    const accountant: Staff = await w.inviteAndAccept(orgId, admin, 'ACCOUNTANT', s.instId);
    const { feeAdjustmentId } = await ok('POST', `${s.base}/fee-adjustments`, accountant.token, { student_fee_charge_id: full.json().chargeId, adjustment_type: 'DEBIT', amount: 1, reason: 'More' });
    expect(code(await w.inject('POST', `${s.base}/fee-adjustments/${feeAdjustmentId}/approve`, admin, {}))).toBe('NORMATIVE_FEE_EXCEEDED');
  });

  it('stops enrolling at the trainee limit of the plan', async () => {
    const s = await makeSchool();
    await app.db.updateTable('subscriptions').set({ max_students: 1 }).where('organization_id', '=', s.orgId).execute();
    const first = await enroll(s);
    const second = await addApproved(s);
    const tryEnroll = () => w.inject('POST', `${s.base}/enrollments`, s.clerk.token, { admission_id: second.admissionId });
    expect(code(await tryEnroll())).toBe('PLAN_LIMIT');
    await ok('POST', `${s.base}/enrollments/${first.enrollmentId}/withdraw`, s.clerk.token, { reason: 'Moved away' });
    expect((await tryEnroll()).statusCode).toBe(201);
  });

  it('pages through students and fee accounts with a total', async () => {
    const s = await makeSchool();
    await addStructure(s);
    for (let i = 0; i < 3; i++) await enroll(s);
    for (const [url, key] of [[`/orgs/${s.orgId}/students?institute_id=${s.instId}&q=Student`, 'students'], [`${s.base}/fee-accounts?outstanding_only=true`, 'feeAccounts']] as const) {
      const pages = [await ok('GET', `${url}&limit=2`, s.admin), await ok('GET', `${url}&limit=2&offset=2`, s.admin)];
      expect(pages.map((p) => [p.total, p[key].length])).toEqual([[3, 2], [3, 1]]);
      expect(new Set(pages.flatMap((p) => p[key].map((r: { id: number }) => r.id))).size).toBe(3);
    }
  });

  it('answers 401 without a sign-in, whether or not the record exists', async () => {
    const s = await makeSchool();
    const studentId = await addStudent(s);
    for (const id of [studentId, 99999999]) expect((await w.inject('GET', `/orgs/${s.orgId}/students/${id}`, null)).statusCode).toBe(401);
    expect((await w.inject('GET', '/no-such-page', null)).statusCode).toBe(404);
  });
});

describe('DGT and Bihar admission rules', () => {
  const code = (res: { json: () => { error?: { code: string } } }) => res.json().error?.code;
  const submit = (s: School, id: number) => w.inject('POST', `${s.base}/admissions/${id}/submit`, s.clerk.token);
  const patchStudent = (s: School, id: number, body: object) => w.inject('PATCH', `/orgs/${s.orgId}/students/${id}`, s.clerk.token, body);

  it('asks for Science and Mathematics in class 10 where the trade needs them', async () => {
    const s = await makeSchool();
    const setRule = (tenth_subject_rule: string) => ok('PATCH', `/platform/trades/${w.m.trade2y}`, w.platformToken, { tenth_subject_rule });
    const old = await addApproved(s); // approved before the rule was known
    await setRule('SCIENCE_MATHS_OR_VOCATIONAL');
    try {
      const studentId = await addStudent(s);
      const id = await addDraft(s, studentId);
      expect(code(await submit(s, id))).toBe('TENTH_SUBJECTS_REQUIRED');
      await patchStudent(s, studentId, { tenth_subjects: 'OTHER' });
      expect(code(await submit(s, id))).toBe('NOT_ELIGIBLE_SCIENCE');
      await patchStudent(s, studentId, { tenth_subjects: 'VOCATIONAL' });
      await setRule('SCIENCE_MATHS');
      expect(code(await submit(s, id))).toBe('NOT_ELIGIBLE_SCIENCE');
      await patchStudent(s, studentId, { tenth_subjects: 'SCIENCE_MATHS' });
      expect((await submit(s, id)).statusCode).toBe(200);
      expect(code(await patchStudent(s, studentId, { tenth_subjects: 'OTHER' }))).toBe('NOT_ELIGIBLE_SCIENCE');
      // An older admission can still be corrected and completed.
      expect((await patchStudent(s, old.studentId, { date_of_birth: '2008-02-01' })).statusCode).toBe(200);
      expect((await patchStudent(s, old.studentId, { tenth_subjects: 'OTHER' })).statusCode).toBe(200);
    } finally {
      await setRule('ANY');
    }
  });

  it('admits only to units in the seat matrix of the session', async () => {
    const s = await makeSchool();
    const id = await addDraft(s, await addStudent(s));
    const matrix = (rows: object[]) => ok('PUT', `${s.base}/seat-matrix`, s.admin, { academic_session_id: sessionId, rows });
    await matrix([]);
    expect(code(await submit(s, id))).toBe('SEAT_MATRIX_REQUIRED');
    await matrix([{ trade_unit_id: s.unitId, seats_in_matrix: 0, mapped_instructors: 0 }]);
    expect(code(await submit(s, id))).toBe('SEATS_FULL');
    await matrix([{ trade_unit_id: s.unitId, seats_in_matrix: 1, mapped_instructors: 1 }]);
    expect((await submit(s, id)).statusCode).toBe(200);
  });

  it('keeps the seat of a trainee who leaves after the PRN was issued', async () => {
    const s = await makeSchool(1);
    const e = await enroll(s);
    await ok('POST', `${s.base}/enrollments/${e.enrollmentId}/verification`, s.clerk.token, { method: 'AADHAAR', consent_collected_at: ADMISSION_DATE, prn_issued: `PRN${uniq()}` });
    const withdraw = (body: object) => w.inject('POST', `${s.base}/enrollments/${e.enrollmentId}/withdraw`, s.clerk.token, { reason: 'Left', ...body });
    expect(code(await withdraw({ release_seat: true }))).toBe('SEAT_HELD_BY_PRN');
    expect((await withdraw({})).statusCode).toBe(200);
    expect((await ok('GET', `${s.base}/enrollments/${e.enrollmentId}`, s.clerk.token)).enrollment.seat_released).toBe(0);
    expect(code(await submit(s, await addDraft(s, await addStudent(s))))).toBe('SEATS_FULL');
  });

  it('gives ITICAT seats in Bihar only to permanent residents', async () => {
    const s = await makeSchool();
    const other = await app.db.insertInto('states').values({ code: 'XX', name: 'Another state' }).executeTakeFirstOrThrow();
    const studentId = await addStudent(s);
    const id = await addDraft(s, studentId, { admission_mode: 'ITICAT', iticat_roll_number: `R${uniq()}`, counselling_round: 'ONLINE', seat_pool: 'OPEN' });
    expect(code(await submit(s, id))).toBe('DOMICILE_REQUIRED');
    await patchStudent(s, studentId, { domicile_state_id: Number(other.insertId) });
    expect(code(await submit(s, id))).toBe('NOT_DOMICILED');
    await patchStudent(s, studentId, { domicile_state_id: w.m.stateId });
    expect((await submit(s, id)).statusCode).toBe(200);
    expect(code(await patchStudent(s, studentId, { domicile_state_id: null }))).toBe('DOMICILE_REQUIRED');
    await app.db.deleteFrom('states').where('id', '=', Number(other.insertId)).execute();
    // A merit admission does not ask for it.
    expect((await submit(s, await addDraft(s, await addStudent(s)))).statusCode).toBe(200);
  });

  it('approves with the needed documents verified, or with a recorded reason', async () => {
    const s = await makeSchool();
    const sc = Number((await app.db.selectFrom('reservation_categories').select('id').where('state_id', '=', w.m.stateId).where('code', '=', 'SC').executeTakeFirstOrThrow()).id);
    const studentId = await addStudent(s, { domicile_state_id: w.m.stateId });
    const id = await addDraft(s, studentId, { seat_category_id: sc, admission_mode: 'ITICAT', iticat_roll_number: `R${uniq()}`, counselling_round: 'ONLINE', seat_pool: 'OPEN' });
    await submit(s, id);
    const approve = (body: object = {}) => w.inject('POST', `${s.base}/admissions/${id}/approve`, s.principal.token, { admission_date: ADMISSION_DATE, ...body });
    const checklist = async () => Object.fromEntries((await ok('GET', `${s.base}/admissions/${id}`, s.clerk.token)).documents.map((d: { doc_type: string; required: boolean; status: string }) => [d.doc_type, `${d.required} ${d.status}`]));
    const upload = async (doc_type: string, verify = true) => {
      const { documentId } = await ok('POST', `/orgs/${s.orgId}/students/${studentId}/documents`, s.clerk.token, { doc_type, original_name: 'a.pdf', mime_type: 'application/pdf', content_base64: PDF.toString('base64') });
      if (verify) await ok('PATCH', `/orgs/${s.orgId}/students/${studentId}/documents/${documentId}`, s.clerk.token, { status: 'VERIFIED' });
    };
    await upload('MARKSHEET');
    await upload('CASTE', false);
    expect(await checklist()).toEqual({ MARKSHEET: 'true VERIFIED', CASTE: 'true UPLOADED', RESIDENCE: 'true MISSING', PHOTO: 'false MISSING', AADHAAR: 'false MISSING' });
    expect((await approve()).json().error).toMatchObject({ code: 'DOCUMENTS_PENDING', details: { documents: ['CASTE', 'RESIDENCE'] } });
    expect((await approve({ missing_documents_reason: 'Originals seen, scan to follow' })).statusCode).toBe(200);
    const [approved] = (await ok('GET', `${s.base}/admissions/${id}`, s.clerk.token)).statusHistory;
    expect(approved.remarks).toBe('Documents pending (CASTE, RESIDENCE): Originals seen, scan to follow');

    const plainStudent = await addStudent(s);
    const plain = await addDraft(s, plainStudent);
    await submit(s, plain);
    const { documentId } = await ok('POST', `/orgs/${s.orgId}/students/${plainStudent}/documents`, s.clerk.token, { doc_type: 'MARKSHEET', original_name: 'a.pdf', mime_type: 'application/pdf', content_base64: PDF.toString('base64') });
    await ok('PATCH', `/orgs/${s.orgId}/students/${plainStudent}/documents/${documentId}`, s.clerk.token, { status: 'VERIFIED' });
    await ok('POST', `${s.base}/admissions/${plain}/approve`, s.principal.token, { admission_date: ADMISSION_DATE });
  });
});

describe('student record', () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64');

  it('keeps earlier examinations with a worked-out percentage, and asks for a new check after a change', async () => {
    const s = await makeSchool();
    const studentId = await addStudent(s);
    const student = `/orgs/${s.orgId}/students/${studentId}`;
    const url = `${student}/qualifications`;
    const tenth = { level: '10TH', board_university: 'BSEB Patna', passing_year: 2024, roll_number: '12345', result_type: 'MARKS', marks_obtained: 333, max_marks: 500 };
    const refused = async (change: object) => (await w.inject('POST', url, s.clerk.token, { ...tenth, ...change })).json().error.code;
    expect(await refused({ marks_obtained: 501 })).toBe('MARKS_ABOVE_MAX');
    expect(await refused({ max_marks: null })).toBe('QUALIFICATION_RESULT_REQUIRED');
    expect(await refused({ result_type: 'CGPA' })).toBe('QUALIFICATION_RESULT_REQUIRED');
    expect(await refused({ passing_year: 2008 })).toBe('PASSING_YEAR_INVALID');
    expect(await refused({ passing_year: 2099 })).toBe('PASSING_YEAR_INVALID');
    expect(await refused({ certificate_file_id: 999999 })).toBe('UNKNOWN_DOCUMENT');
    expect((await w.inject('POST', url, s.accountant.token, tenth)).statusCode).toBe(403);

    const { qualificationId } = await ok('POST', url, s.clerk.token, tenth);
    expect(await refused({})).toBe('DUPLICATE');
    const row = `${url}/${qualificationId}`;
    await ok('POST', `${row}/verify`, s.clerk.token);
    const read = async () => (await ok('GET', student, s.clerk.token)).qualifications;
    expect(await read()).toMatchObject([{ level: '10TH', percentage: '66.60', verified_at: expect.any(String) }]);
    await ok('PUT', row, s.clerk.token, { ...tenth, result_type: 'CGPA', cgpa: 7.4, percentage: 70.3 });
    expect(await read()).toMatchObject([{ result_type: 'CGPA', cgpa: '7.40', marks_obtained: null, max_marks: null, percentage: '70.30', verified_at: null }]);
    const other = await addStudent(s);
    expect((await w.inject('DELETE', `/orgs/${s.orgId}/students/${other}/qualifications/${qualificationId}`, s.clerk.token)).statusCode).toBe(404);
    expect((await w.inject('DELETE', row, s.clerk.token)).statusCode).toBe(204);
    expect(await read()).toEqual([]);
  });

  it('shows the uploaded photo until it is rejected', async () => {
    const s = await makeSchool();
    const student = `/orgs/${s.orgId}/students/${await addStudent(s)}`;
    const { documentId } = await ok('POST', `${student}/documents`, s.clerk.token, { doc_type: 'PHOTO', original_name: 'p.png', mime_type: 'image/png', content_base64: PNG });
    const { photo_url, signature_url, documents } = await ok('GET', student, s.clerk.token);
    expect(documents).toMatchObject([{ doc_type: 'PHOTO', file_id: expect.any(Number) }]);
    expect(signature_url).toBeNull();
    expect((await app.inject({ method: 'GET', url: photo_url })).headers['content-type']).toBe('image/png');
    expect((await app.inject({ method: 'GET', url: photo_url.replace(/.$/, (c: string) => (c === '0' ? '1' : '0')) })).json().error.code).toBe('INVALID_SIGNATURE');
    await ok('PATCH', `${student}/documents/${documentId}`, s.clerk.token, { status: 'REJECTED' });
    expect((await ok('GET', student, s.clerk.token)).photo_url).toBeNull();
    // Ids of files are never taken from the caller.
    expect((await w.inject('PATCH', student, s.clerk.token, { photo_file_id: 1 })).statusCode).toBe(422);
  });

  it('prints the logo of the institute on its receipts', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    const { paymentId } = (await pay(s, e.accountId, 100)).json();
    const receipt = async () => (await ok('GET', `${s.base}/fee-payments/${paymentId}/receipt`, s.accountant.token)).institute;
    expect((await receipt()).logo_url).toBeNull();
    const logo = (content_base64: string, token = s.admin) => w.inject('PUT', `${s.base}/logo`, token, { original_name: 'logo.png', content_base64 });
    expect((await logo(PNG, s.clerk.token)).statusCode).toBe(403);
    expect((await logo(PDF.toString('base64'))).json().error.code).toBe('LOGO_NOT_A_PICTURE');
    expect((await logo(PNG)).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: (await receipt()).logo_url })).statusCode).toBe(200);
    expect((await w.inject('DELETE', `${s.base}/logo`, s.admin)).statusCode).toBe(204);
    expect(await receipt()).toMatchObject({ logo_url: null, official_name: expect.any(String) });
  });
});

describe('closed institutes and units', () => {
  it('take in nobody, while trainees already there go on', async () => {
    const s = await makeSchool();
    const inTraining = await enroll(s);
    const draft = await addDraft(s, await addStudent(s));
    await ok('PATCH', `/orgs/${s.orgId}/institutes/${s.instId}`, s.admin, { status: 'INACTIVE' });
    const submit = () => w.inject('POST', `${s.base}/admissions/${draft}/submit`, s.admin);
    expect((await submit()).json().error.code).toBe('INSTITUTE_INACTIVE');
    const studentId = await addStudent(s);
    expect((await w.inject('POST', `${s.base}/admissions`, s.admin, { student_id: studentId, batch_id: s.batchId, admission_mode: 'MERIT', seat_category_id: categoryId })).json().error.code).toBe('INSTITUTE_INACTIVE');
    expect((await w.inject('POST', `${s.base}/batches`, s.admin, { trade_unit_id: s.unitId, academic_intake_id: intakeId })).json().error.code).toBe('INSTITUTE_INACTIVE');
    await ok('POST', `${s.base}/enrollments/${inTraining.enrollmentId}/withdraw`, s.admin, { reason: 'Institute closes', release_seat: true });

    await ok('PATCH', `/orgs/${s.orgId}/institutes/${s.instId}`, s.admin, { status: 'ACTIVE' });
    await ok('PATCH', `${s.base}/trade-units/${s.unitId}`, s.admin, { status: 'SUSPENDED', affiliation_order_ref: 'Order 1' });
    expect((await submit()).json().error.code).toBe('UNIT_NOT_ACTIVE');
    await ok('PATCH', `${s.base}/trade-units/${s.unitId}`, s.admin, { status: 'ACTIVE', affiliation_order_ref: 'Order 2' });
    expect((await submit()).statusCode).toBe(200);
  });
});

describe('refusals that protect money and records', () => {
  const refusal = async (method: string, url: string, token: string, payload?: unknown) => (await w.inject(method, url, token, payload)).json().error?.code;

  it('keeps each drawer with its collector and never below the cash in it', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    const { drawerId } = await ok('POST', `${s.base}/cash-drawers`, s.accountant.token, { opening_balance: 100 });
    const drawer = `${s.base}/cash-drawers/${drawerId}`;
    const out = { movement_type: 'BANK_DEPOSIT_OUT', amount: 100.01, reason: 'Bank' };
    expect(await refusal('POST', `${s.base}/cash-drawers`, s.accountant.token, {})).toBe('DRAWER_ALREADY_OPEN');
    expect(await refusal('POST', `${drawer}/movements`, s.accountant.token, out)).toBe('INSUFFICIENT_DRAWER_CASH');
    const second = await w.inviteAndAccept(s.orgId, s.admin, 'ACCOUNTANT', s.instId);
    expect(await refusal('POST', `${drawer}/movements`, second.token, { ...out, amount: 1 })).toBe('NOT_DRAWER_OWNER');
    expect(await refusal('POST', `${drawer}/close`, second.token, { actual_closing_balance: 100 })).toBe('NOT_DRAWER_OWNER');
    // A cash refund cannot take more than the drawer holds.
    await pay(s, e.accountId, 6500);
    const { feeRefundId } = await ok('POST', `${s.base}/fee-refunds`, s.accountant.token, { student_fee_account_id: e.accountId, amount: 500, refund_method: 'CASH', reason: 'Paid twice' });
    await ok('POST', `${s.base}/fee-refunds/${feeRefundId}/approve`, s.principal.token);
    expect(await refusal('POST', `${s.base}/fee-refunds/${feeRefundId}/pay`, s.accountant.token)).toBe('INSUFFICIENT_DRAWER_CASH');
    await ok('POST', `${drawer}/close`, s.accountant.token, { actual_closing_balance: 100 });
    expect(await refusal('POST', `${drawer}/movements`, s.accountant.token, { ...out, amount: 1 })).toBe('DRAWER_CLOSED');
  });

  it('allocates a payment only within the charges and the amount', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    const [charge] = (await account(s, e.accountId)).charges as { id: number; amount: string }[];
    const allocate = async (amount: number, allocations: object[]) => (await pay(s, e.accountId, amount, { allocations })).json().error?.code;
    expect(await allocate(500, [{ charge_id: charge!.id, amount: 501 }])).toBe('OVER_ALLOCATION');
    expect(await allocate(9000, [{ charge_id: charge!.id, amount: Number(charge!.amount) + 1 }])).toBe('OVER_ALLOCATION');
    expect(await allocate(500, [{ charge_id: charge!.id, amount: 100 }, { charge_id: charge!.id, amount: 100 }])).toBe('DUPLICATE_CHARGE_ALLOCATION');
    const elsewhere = await enroll(s);
    const foreign = (await account(s, elsewhere.accountId)).charges[0].id as number;
    expect(await allocate(500, [{ charge_id: foreign, amount: 100 }])).toBe('UNKNOWN_CHARGE');
    expect((await pay(s, e.accountId, 500, { reference_number: null })).json().error.code).toBe('PAYMENT_REFERENCE_REQUIRED');
    expect((await pay(s, e.accountId, 500, { idempotency_key: undefined })).json().error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    const { feeAdjustmentId } = await ok('POST', `${s.base}/fee-adjustments`, s.accountant.token, { student_fee_charge_id: charge!.id, adjustment_type: 'CREDIT', amount: Number(charge!.amount) + 1, reason: 'Wrong amount' });
    expect(await refusal('POST', `${s.base}/fee-adjustments/${feeAdjustmentId}/approve`, s.principal.token)).toBe('OVER_ADJUSTMENT');
    expect((await account(s, e.accountId)).balance.balance).toBe('6000.00');
  });

  it('reverses a payment on one request, and never prints its receipt again', async () => {
    const s = await makeSchool();
    await addStructure(s);
    const e = await enroll(s);
    const { paymentId } = (await pay(s, e.accountId, 6000)).json();
    const ask = { original_payment_id: paymentId, reason: 'Transfer failed' };
    const { feePaymentReversalId } = await ok('POST', `${s.base}/fee-payment-reversals`, s.accountant.token, ask);
    expect(await refusal('POST', `${s.base}/fee-payment-reversals`, s.accountant.token, ask)).toBe('OPEN_REVERSAL_EXISTS');
    await ok('POST', `${s.base}/fee-payment-reversals/${feePaymentReversalId}/approve`, s.principal.token);
    await ok('POST', `${s.base}/fee-payment-reversals/${feePaymentReversalId}/execute`, s.accountant.token);
    expect(await refusal('POST', `${s.base}/fee-payments/${paymentId}/receipt/print`, s.accountant.token)).toBe('RECEIPT_VOID');
    expect(await refusal('POST', `${s.base}/fee-payment-reversals`, s.accountant.token, ask)).toBe('PAYMENT_NOT_POSTED');
  });

  it('changes a fee structure only while it is a draft, and opens an account only once', async () => {
    const s = await makeSchool();
    const none = await enroll(s);
    expect(await refusal('POST', `${s.base}/fee-accounts`, s.accountant.token, { enrollment_id: none.enrollmentId })).toBe('NO_FEE_STRUCTURE');
    const { tuition } = await addStructure(s);
    const e = await enroll(s);
    expect(await refusal('POST', `${s.base}/fee-accounts`, s.accountant.token, { enrollment_id: e.enrollmentId })).toBe('ALREADY_OPEN');
    const { feeStructures } = await ok('GET', `${s.base}/fee-structures`, s.admin);
    expect(await refusal('PATCH', `${s.base}/fee-structures/${feeStructures[0].id}`, s.admin, { structure_name: 'Changed' })).toBe('STRUCTURE_NOT_DRAFT');
    const draft = { cts_trade_id: w.m.trade2y, structure_code: 'E2', structure_name: 'Second', effective_from: '2026-04-01', items: [{ fee_head_id: tuition, course_year: 1, amount: 1 }] };
    expect(await refusal('POST', `${s.base}/fee-structures`, s.admin, { ...draft, effective_to: '2026-03-31' })).toBe('INVALID_EFFECTIVE_DATES');
    expect(await refusal('POST', `${s.base}/fee-structures`, s.admin, { ...draft, items: [...draft.items, ...draft.items] })).toBe('DUPLICATE_STRUCTURE_ITEM');
    await ok('PATCH', `/orgs/${s.orgId}/fee-heads/${tuition}`, s.admin, { status: 'INACTIVE' });
    expect(await refusal('POST', `${s.base}/fee-structures`, s.admin, draft)).toBe('FEE_HEAD_INACTIVE');
  });

  it('checks who a transfer is for, and what SIDH needs for each kind of verification', async () => {
    const s = await makeSchool();
    const [a, b] = [await enroll(s), await enroll(s)];
    const own = `${s.base}/enrollments/${a.enrollmentId}`;
    expect(await refusal('POST', `${own}/transfer`, s.admin, { to_admission_id: b.admissionId })).toBe('STUDENT_MISMATCH');
    expect(await refusal('POST', `${own}/transfer`, s.admin, { to_admission_id: a.admissionId })).toBe('SAME_INSTITUTE');
    expect(await refusal('POST', `${own}/transfer`, s.admin, { to_admission_id: 99999999 })).toBe('UNKNOWN_ADMISSION');
    expect(await refusal('POST', `${own}/verification`, s.clerk.token, { method: 'NON_AADHAAR', prn_issued: 'P1' })).toBe('NODAL_ITI_REQUIRED');
    const verified = () => ({ method: 'NON_AADHAAR', nodal_iti_mis_code: 'GR10000001', non_aadhaar_reason: 'No Aadhaar', prn_issued: `PRN${uniq()}` });
    await ok('POST', `${own}/verification`, s.clerk.token, verified());
    expect(await refusal('POST', `${own}/verification`, s.clerk.token, verified())).toBe('ALREADY_ACTIVE');
    const student = `/orgs/${s.orgId}/students/${a.studentId}`;
    expect(await refusal('POST', `${student}/documents`, s.clerk.token, { doc_type: 'AADHAAR', document_number: '123412341234', original_name: 'a.pdf', mime_type: 'application/pdf', content_base64: PDF.toString('base64') })).toBe('AADHAAR_NUMBER_NOT_STORED');
    expect(await refusal('PATCH', student, s.clerk.token, { is_pwd: true })).toBe('PWD_CATEGORY_REQUIRED');
  });
});
