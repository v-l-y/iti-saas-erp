/**
 * Fill a trial database with one dummy ITI, so that every screen has something to show:
 *   npm run db:masters && npm run demo
 * The trades, subjects, session dates and exam cycles are the official DGT masters. Everything else is invented and
 * recognisable: the ITI is "DEMO ITI", every person has the surname Demo, mobile numbers start with 1 and mail
 * addresses end in .example, so no message can reach anyone.
 * It goes through the API like a person at the screen would, so the dummy data obeys every rule. Not for a real installation.
 */
import { randomBytes } from 'node:crypto';
import { buildApp } from '../app.js';
import { hashPassword } from '../auth/crypto.js';
import { loadConfig } from '../config.js';
import { insertedId } from '../db/index.js';

const ORG_CODE = 'demo-iti';
const MIS_CODE = 'DEMO000001';
const TODAY = '2026-12-22';
const FIRST = ['Aarav', 'Priya', 'Rahul', 'Neha', 'Vikash', 'Anjali', 'Sonu', 'Kajal', 'Amit', 'Pooja', 'Rohit', 'Khushboo', 'Deepak', 'Rani', 'Manish', 'Soni', 'Sandeep', 'Nisha', 'Gautam', 'Shabnam', 'Imran', 'Rekha', 'Bablu', 'Sunita'];
const MIDDLE = ['Kumar', 'Kumari', 'Raj', 'Bharti'];
const CATEGORIES = ['EBC', 'UR', 'SC', 'BC', 'UR', 'EBC', 'BC', 'UR', 'EWS', 'EBC'];
const FILE = { original_name: 'demo.pdf', content_base64: Buffer.from('%PDF-1.4\n% Demo file, no real document\n').toString('base64') };

const config = { ...loadConfig(), RATE_LIMIT_PER_MINUTE: 0, OUTBOX_DRY_RUN: 'true' as const };
if (config.NODE_ENV === 'production') {
  console.error('Not on a production server: this makes dummy trainees and money.');
  process.exit(2);
}
const password = process.env.DEMO_PASSWORD ?? `Demo-${randomBytes(6).toString('hex')}`;
const app = await buildApp({ ...config, NODE_ENV: 'test' });
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(token: string | null, method: string, url: string, payload?: object): Promise<Row> {
  const res = await app.inject({ method: method as 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload ? { payload } : {}) });
  if (res.statusCode >= 300) throw new Error(`${method} ${url} -> ${res.statusCode} ${res.body}`);
  return res.body ? res.json() : {};
}
/** Signed in, with the password given again for the steps that ask for it. */
async function signIn(login: string): Promise<string> {
  const { token } = await call(null, 'POST', '/auth/login', { login, password });
  await call(token, 'POST', '/auth/step-up', { password });
  return token;
}

async function makeDemo(platform: string) {
  // ---------- Masters ----------
  const masters = (path: string) => call(platform, 'GET', `/masters/${path}`);
  const { trades } = await masters('trades');
  const trade = (code: string): Row => {
    const found = trades.find((t: Row) => t.dgt_trade_code === code);
    if (!found) throw new Error('The DGT masters are missing: run "npm run db:masters" first');
    return found;
  };
  const { sessions } = await masters('academic-sessions');
  const session = (year: number): number => sessions.find((s: Row) => s.session_year === year).id;
  const { intakes } = await masters('intakes');
  const intake = (year: number, pattern: string): number => intakes.find((i: Row) => i.academic_session_id === session(year) && i.training_pattern === pattern).id;
  const { examCycles } = await masters('exam-cycles');
  const cycle = (code: string): number => examCycles.find((c: Row) => c.code === code).id;
  const state = (await masters('states')).states.find((s: Row) => s.code === 'BR').id as number;
  const district = (await masters(`districts?state_id=${state}`)).districts.find((d: Row) => d.name === 'Patna').id as number;
  const { categories } = await masters(`reservation-categories?state_id=${state}`);
  const category = (code: string): number => categories.find((c: Row) => c.code === code).id;
  const place = { address_line: 'Demo Road 1', village_city: 'Demo Nagar', district_id: district, state_id: state, pin_code: '800001' };

  // ---------- Organization, ITI and its people ----------
  if (!(await call(platform, 'GET', '/platform/plans')).plans.some((p: Row) => p.code === 'DEMO')) {
    await call(platform, 'POST', '/platform/plans', { code: 'DEMO', name: 'Demo (dummy data)', billing_cycle: 'YEARLY', price: 0, max_institutes: 2, max_students: 500, max_users: 30, trial_days: 365, is_public: false });
  }
  const created = await call(platform, 'POST', '/platform/organizations', {
    code: ORG_CODE, legal_name: 'DEMO Shiksha Samiti (dummy data)', display_name: 'DEMO Shiksha Samiti', org_type: 'SOCIETY', plan_code: 'DEMO', contact_name: 'Admin Demo', contact_email: 'admin@iti.example', admin: { email: 'admin@iti.example' },
  });
  await call(null, 'POST', '/auth/invitations/accept', { token: created.invitation.token, name: 'Admin Demo', password });
  const admin = await signIn('admin@iti.example');
  const org = `/orgs/${created.organizationId}`;
  const { instituteId } = await call(admin, 'POST', `${org}/institutes`, {
    official_name: 'DEMO ITI, Patna (dummy data)', short_name: 'DEMO ITI', mis_code: MIS_CODE, ownership: 'PRIVATE', established_year: 2012, email: 'office@iti.example',
    affiliation_granted_on: '2021-08-01', affiliation_valid_until: '2027-07-31', ...place,
  });
  const iti = `${org}/institutes/${instituteId}`;
  const staffLogin = async (role: string, name: string) => {
    const email = `${role.toLowerCase()}@iti.example`;
    const { token } = await call(admin, 'POST', `${org}/invitations`, { email, role_code: role, institute_id: instituteId });
    await call(null, 'POST', '/auth/invitations/accept', { token, name, password });
    return signIn(email);
  };
  const principal = await staffLogin('PRINCIPAL', 'Principal Demo');
  const accountant = await staffLogin('ACCOUNTANT', 'Accountant Demo');
  const clerk = await staffLogin('CLERK', 'Clerk Demo');
  const instructor = await staffLogin('INSTRUCTOR', 'Instructor Demo');

  // ---------- Shifts, units, seats ----------
  const { shiftId } = await call(admin, 'POST', `${iti}/shifts`, { code: 'S1', name: 'First shift', start_time: '08:00', end_time: '14:00' });
  const { shiftId: secondShift } = await call(admin, 'POST', `${iti}/shifts`, { code: 'S2', name: 'Second shift', start_time: '14:00', end_time: '20:00' });
  const unit = async (code: string, unit_no: number, sidh_shift_no = 1, shift = shiftId) => (await call(admin, 'POST', `${iti}/trade-units`, {
    cts_trade_id: trade(code).id, shift_id: shift, sidh_shift_no, unit_no, affiliation_body: 'NCVT', affiliated_from: '2021-08-01', sanctioned_seats: trade(code).seats_per_unit,
  })).tradeUnitId as number;
  const units = {
    electricianA: await unit('DGT/1001', 1), electricianB: await unit('DGT/1001', 2), fitter: await unit('DGT/1002', 1),
    copa: await unit('DGT/1003', 1), welder: await unit('DGT/1004', 1), dataEntry: await unit('DGT/2015', 1, 6, secondShift),
  };
  const seats = (id: number, code: string) => ({ trade_unit_id: id, seats_in_matrix: trade(code).seats_per_unit, mapped_instructors: 1 });
  await call(admin, 'PUT', `${iti}/seat-matrix`, { academic_session_id: session(2025), rows: [seats(units.electricianA, 'DGT/1001'), seats(units.copa, 'DGT/1003')] });
  await call(admin, 'PUT', `${iti}/seat-matrix`, { academic_session_id: session(2026), rows: [
    seats(units.electricianB, 'DGT/1001'), seats(units.fitter, 'DGT/1002'), seats(units.copa, 'DGT/1003'), seats(units.welder, 'DGT/1004'), seats(units.dataEntry, 'DGT/2015'),
  ] });

  // ---------- Fee structures, inside the DGT limit for private ITIs ----------
  const head = async (head_code: string, head_name: string, is_refundable = false) => (await call(admin, 'POST', `${org}/fee-heads`, { head_code, head_name, is_refundable })).feeHeadId as number;
  const [tuition, development, caution] = [await head('TUITION', 'Tuition fee'), await head('DEVELOPMENT', 'Development fee'), await head('CAUTION', 'Caution money', true)];
  for (const [code, name, amount] of [['DGT/1001', 'Electrician', 22000], ['DGT/1002', 'Fitter', 22000], ['DGT/1003', 'COPA', 16000], ['DGT/1004', 'Welder', 20000], ['DGT/2015', 'Data Entry Operator', 9000]] as const) {
    const items = [{ fee_head_id: tuition, course_year: 1, amount }, { fee_head_id: development, course_year: 1, amount: 2000 }, { fee_head_id: caution, course_year: 1, amount: 1000 }];
    if (trade(code).duration_months > 12) items.push({ fee_head_id: tuition, course_year: 2, amount }, { fee_head_id: development, course_year: 2, amount: 2000 });
    const { feeStructureId } = await call(admin, 'POST', `${iti}/fee-structures`, { cts_trade_id: trade(code).id, structure_code: code.replace('/', '-'), structure_name: `${name} fee (demo)`, effective_from: '2025-04-01', items });
    await call(admin, 'POST', `${iti}/fee-structures/${feeStructureId}/activate`);
  }

  // ---------- Trainees ----------
  let person = 0;
  async function addStudent(minAge: number, qualification: '8TH' | '10TH', year: number) {
    const n = person++;
    const female = n % 2 === 1;
    const code = CATEGORIES[n % CATEGORIES.length]!;
    const { studentId } = await call(clerk, 'POST', `${org}/students`, {
      home_institute_id: instituteId, full_name: `${FIRST[n % FIRST.length]} ${female ? 'Kumari' : MIDDLE[(n >> 1) % 2 * 2]} Demo`, father_name: `${FIRST[(n * 6 + 2) % 12 * 2]} Demo`, mother_name: `${FIRST[(n * 4 + 1) % 12 * 2 + 1]} Demo`,
      date_of_birth: `${year - minAge - 2 - (n % 4)}-0${(n % 7) + 1}-1${n % 9}`, gender: female ? 'FEMALE' : 'MALE', reservation_category_id: category(code), is_ews: code === 'EWS',
      sidh_highest_qualification: n % 5 === 0 && qualification === '10TH' ? '12TH' : qualification, tenth_subjects: qualification === '10TH' ? 'SCIENCE_MATHS' : null, mobile: String(1000000001 + n), email: n % 10 === 9 ? null : `trainee${n + 1}@iti.example`, domicile_state_id: state, ...place,
    });
    return { studentId: studentId as number, category: category(code), n };
  }
  type Batch = { id: number; year: number; code: string; date: string };
  async function makeBatch(unitId: number, code: string, year: number, date: string, pattern = 'REGULAR'): Promise<Batch> {
    return { id: (await call(admin, 'POST', `${iti}/batches`, { trade_unit_id: unitId, academic_intake_id: intake(year, pattern) })).batchId, year, code, date };
  }
  async function apply(batch: Batch, status: 'DRAFT' | 'SUBMITTED' | 'APPROVED') {
    const t = trade(batch.code);
    const s = await addStudent(t.min_age_years, t.min_qualification === '8TH' ? '8TH' : '10TH', batch.year);
    const { admissionId } = await call(clerk, 'POST', `${iti}/admissions`, {
      student_id: s.studentId, batch_id: batch.id, application_date: batch.date, ...(s.n % 3 === 0 ? { admission_mode: 'ITICAT', iticat_roll_number: `DEMOROLL${s.n + 1}`, counselling_round: 'ONLINE', seat_pool: 'OPEN' } : { admission_mode: 'MERIT' }), merit_rank: 1000 + s.n * 37, seat_category_id: s.category,
      medical_fit_on: batch.date, state_reg_number: `DEMO${batch.year}${String(s.n + 1).padStart(4, '0')}`,
    });
    if (status !== 'DRAFT') await call(clerk, 'POST', `${iti}/admissions/${admissionId}/submit`);
    if (status === 'APPROVED') await call(principal, 'POST', `${iti}/admissions/${admissionId}/approve`, { admission_date: batch.date, missing_documents_reason: 'Dummy data: originals seen' });
    return { admissionId: admissionId as number, n: s.n };
  }
  type Trainee = { enrollmentId: number; accountId: number; n: number };
  async function enroll(batch: Batch, count: number, withoutPrn = 0): Promise<Trainee[]> {
    const list: Trainee[] = [];
    for (let i = 0; i < count; i++) {
      const { admissionId, n } = await apply(batch, 'APPROVED');
      const e = await call(clerk, 'POST', `${iti}/enrollments`, { admission_id: admissionId });
      if (i < count - withoutPrn) await call(clerk, 'POST', `${iti}/enrollments/${e.enrollmentId}/verification`, { method: 'AADHAAR', status: 'VERIFIED', consent_collected_at: batch.date, prn_issued: `DEMO${batch.year}P${String(n + 1).padStart(5, '0')}` });
      list.push({ enrollmentId: e.enrollmentId, accountId: e.feeAccountId, n });
    }
    return list;
  }
  const electricians25 = await makeBatch(units.electricianA, 'DGT/1001', 2025, '2025-08-25');
  const copa25 = await makeBatch(units.copa, 'DGT/1003', 2025, '2025-08-28');
  const second = await enroll(electricians25, 14);
  const passedOut = await enroll(copa25, 16);
  const electricians26 = await makeBatch(units.electricianB, 'DGT/1001', 2026, '2026-08-04');
  const fitters26 = await makeBatch(units.fitter, 'DGT/1002', 2026, '2026-08-05');
  const copa26 = await makeBatch(units.copa, 'DGT/1003', 2026, '2026-08-06');
  const welders26 = await makeBatch(units.welder, 'DGT/1004', 2026, '2026-08-07');
  const first: [Batch, Trainee[]][] = [[electricians26, await enroll(electricians26, 15)], [fitters26, await enroll(fitters26, 11, 1)], [copa26, await enroll(copa26, 18, 2)], [welders26, await enroll(welders26, 9)]];
  // The second batch of the 6-month trade takes applications until 18.01.2027
  const dataEntry27 = await makeBatch(units.dataEntry, 'DGT/2015', 2026, '2026-12-21', 'BATCH_II');
  for (const status of ['APPROVED', 'APPROVED', 'SUBMITTED', 'SUBMITTED', 'SUBMITTED', 'DRAFT', 'DRAFT'] as const) await apply(dataEntry27, status);

  // ---------- Fees ----------
  let receipt = 0;
  const pay = (accountId: number, amount: number, date: string) => call(accountant, 'POST', `${iti}/fee-payments`, {
    student_fee_account_id: accountId, amount, payment_method: 'UPI', reference_number: `DEMOUPI${String(++receipt).padStart(5, '0')}`, payment_date: `${date}T11:00:00+05:30`, idempotency_key: `demo-${receipt}`,
  });
  const cash = (accountId: number, amount: number) => call(accountant, 'POST', `${iti}/fee-payments`, { student_fee_account_id: accountId, amount, payment_method: 'CASH', idempotency_key: `demo-cash-${++receipt}` });
  for (const t of second) await pay(t.accountId, 25000, '2025-09-10');
  for (const [i, t] of passedOut.entries()) await pay(t.accountId, i === 5 ? 12000 : 19000, '2025-09-12');
  const { drawerId } = await call(accountant, 'POST', `${iti}/cash-drawers`, { opening_balance: 500 });
  let inCash = 0;
  for (const [batch, list] of first) {
    const total = { 'DGT/1001': 25000, 'DGT/1002': 25000, 'DGT/1003': 19000, 'DGT/1004': 23000 }[batch.code]!;
    for (const [i, t] of list.entries()) {
      if (i % 4 < 2) await pay(t.accountId, total, '2026-08-18');
      else if (i % 4 === 2) await pay(t.accountId, 10000, '2026-08-20');
      if (i === 6) { await cash(t.accountId, 3000); inCash += 3000; }
    }
  }
  // Those who still owe were asked to pay by the end of November, so the list of defaulters has names in it.
  for (const [batch] of first) await call(accountant, 'POST', `${iti}/batches/${batch.id}/fee-due-date`, { next_due_date: '2026-11-30', reason: 'Dummy data: second instalment' });
  const [, copaList] = first[2]!;
  const waiver = (accountId: number, amount: number, scheme_name: string) => call(accountant, 'POST', `${iti}/fee-waivers`, { student_fee_account_id: accountId, waiver_type: 'SCHOLARSHIP', scheme_name, amount, reason: 'Dummy data: scholarship order seen' });
  const { feeWaiverId } = await waiver(copaList[3]!.accountId, 5000, 'Demo scholarship');
  await call(principal, 'POST', `${iti}/fee-waivers/${feeWaiverId}/approve`);
  await waiver(copaList[7]!.accountId, 4000, 'Demo scholarship');
  await call(accountant, 'POST', `${iti}/cash-drawers/${drawerId}/movements`, { movement_type: 'BANK_DEPOSIT_OUT', amount: 5000, reason: 'Dummy data: deposited in the bank' });
  await call(accountant, 'POST', `${iti}/cash-drawers/${drawerId}/close`, { actual_closing_balance: 500 + inCash - 5000 });
  const leaver = first[3]![1][8]!;
  await call(clerk, 'POST', `${iti}/enrollments/${leaver.enrollmentId}/withdraw`, { reason: 'Dummy data: moved to another city' });

  // ---------- Attendance ----------
  const courseYear = async (batch: Batch, year: number): Promise<number> => (await call(instructor, 'GET', `${iti}/attendance/course-years`)).courseYears.find((y: Row) => y.batch_id === batch.id && y.course_year === year).id;
  const presence = (n: number, working: number) => Math.max(0, working - (n % 5) - (n % 11 === 7 ? 6 : 0));
  const months = async (yearId: number, list: Trainee[], days: [string, number][]) => {
    for (const [month, working_days] of days) {
      await call(instructor, 'PUT', `${iti}/attendance/course-years/${yearId}/monthly`, { month, working_days, trainees: list.map((t, i) => ({ enrollment_id: t.enrollmentId, present_days: presence(t.n + i, working_days) })) });
    }
  };
  const lastYear: [string, number][] = [['2025-09', 24], ['2025-10', 20], ['2025-11', 23], ['2025-12', 25], ['2026-01', 24], ['2026-02', 23], ['2026-03', 22], ['2026-04', 24], ['2026-05', 25], ['2026-06', 13]];
  const thisYear: [string, number][] = [['2026-08', 16], ['2026-09', 24], ['2026-10', 20], ['2026-11', 21]];
  const secondYear1 = await courseYear(electricians25, 1);
  const copaYear = await courseYear(copa25, 1);
  await months(secondYear1, second, lastYear);
  await months(copaYear, passedOut, lastYear);

  // ---------- Formative marks, AITT July 2026, results ----------
  const formative = async (yearId: number, list: Trainee[], components: [string, number, string][]) => {
    for (const [assessment_component, max_marks, assessed_on] of components) {
      await call(instructor, 'PUT', `${iti}/assessment/course-years/${yearId}/marks`, { assessment_component, max_marks, assessed_on, marks: list.map((t) => ({ enrollment_id: t.enrollmentId, marks_obtained: Math.round(max_marks * (0.66 + (t.n % 8) * 0.04)) })) });
    }
  };
  const fullYear: [string, number, string][] = [['Learning outcomes, first half', 100, '2026-01-20'], ['Learning outcomes, second half', 100, '2026-06-05']];
  const mains = cycle('AITT-2026-07-MAINS');
  const { subjects } = await call(platform, 'GET', '/masters/trade-subjects');
  const exam = async (yearId: number, code: string, list: Trainee[]) => {
    await formative(yearId, list, fullYear);
    const at = { exam_cycle_id: mains, course_year_id: yearId };
    for (const [fee_type, amount] of [['CBT', 213], ['PRACTICAL', 0]] as const) {
      await call(principal, 'POST', `${iti}/exams/fees`, { exam_cycle_id: mains, fee_type, payer_type: 'ITI', payment_channel: 'SIDH_ONLINE', sidh_transaction_ref: `DEMO-${fee_type}-${yearId}`, paid_on: '2026-06-12', items: list.map((t) => ({ enrollment_id: t.enrollmentId, amount })) });
    }
    await call(principal, 'POST', `${iti}/exams/eligibility/finalise`, { ...at, trainees: list.map((t) => ({ enrollment_id: t.enrollmentId, learning_hours: 1200, ojt_hours: 150 })) });
    await call(principal, 'POST', `${iti}/exams/eligibility/uploaded`, { ...at, enrollment_ids: list.map((t) => t.enrollmentId) });
    const subject = (name: string): number => subjects.find((s: Row) => s.cts_trade_id === trade(code).id && s.course_year === 1 && s.subject_code === name).id;
    // Those with too little attendance do not sit the exam. Of the others one fails Trade Theory and one was absent from
    // the practical; both have the supplementary exam before them.
    const { trainees } = await call(principal, 'GET', `${iti}/exams/eligibility?exam_cycle_id=${mains}&course_year_id=${yearId}`);
    const eligible = new Set(trainees.filter((t: Row) => t.saved.status === 'ELIGIBLE').map((t: Row) => t.enrollment_id));
    const sitting = list.map((t, i) => ({ t, i })).filter(({ t }) => eligible.has(t.enrollmentId));
    await call(principal, 'POST', `${iti}/exams/results`, {
      ...at, result_declared_on: '2026-08-10', source_reference: 'Dummy data, in place of the SIDH result page',
      trainees: sitting.map(({ t, i }) => ({
        enrollment_id: t.enrollmentId, exam_roll_number: `DEMO26R${String(t.n + 1).padStart(4, '0')}`,
        marks: [
          { trade_subject_id: subject('TT'), marks_obtained: i === 4 ? 28 : 48 + (t.n % 9) * 5 }, { trade_subject_id: subject('ES'), marks_obtained: 26 + (t.n % 11) * 2 },
          { trade_subject_id: subject('TP'), marks_obtained: i === 8 ? null : 172 + (t.n % 13) * 5, is_absent: i === 8 }, { trade_subject_id: subject('OJT'), marks_obtained: 62 + (t.n % 9) * 4 },
        ],
      })),
    });
    return sitting.filter(({ i }) => i !== 4 && i !== 8).map(({ t }) => t);
  };
  await exam(secondYear1, 'DGT/1001', second);
  const passed = await exam(copaYear, 'DGT/1003', passedOut);

  // Those who passed the one-year trade: marksheet and certificate have come, some are handed over
  await call(principal, 'POST', `${iti}/enrollments/complete`, { enrollment_ids: passedOut.map((t) => t.enrollmentId) });
  for (const [i, t] of passed.entries()) {
    for (const [certificate_type, extra] of [['MARKSHEET', { course_year: 1 }], ['NTC', {}]] as const) {
      const { certificateId } = await call(principal, 'POST', `${iti}/exams/certificates`, { enrollment_id: t.enrollmentId, certificate_type, ...extra, certificate_number: `DEMO-${certificate_type}-${String(t.n + 1).padStart(4, '0')}`, issue_date: '2026-09-15', received_at: '2026-09-21' });
      if (i < 9) await call(principal, 'POST', `${iti}/exams/certificates/${certificateId}/hand-over`, { handed_over_to: 'The trainee (demo)', handed_over_on: '2026-10-05' });
    }
  }

  // ---------- The running year ----------
  await call(principal, 'POST', `${iti}/batches/${electricians25.id}/course-years/2/confirm`, { training_start_date: '2026-08-10', expected_end_date: '2027-05-29' });
  for (const [i, t] of second.entries()) if (i % 3 !== 2) await pay(t.accountId, i % 3 === 0 ? 24000 : 12000, '2026-08-22');
  const running: [number, Trainee[]][] = [[await courseYear(electricians25, 2), second]];
  for (const [batch, list] of first) running.push([await courseYear(batch, 1), list.filter((t) => t !== leaver)]);
  for (const [yearId, list] of running) {
    await months(yearId, list, thisYear);
    await call(instructor, 'POST', `${iti}/attendance/course-years/${yearId}/days/fill`, { from_date: '2026-12-01', to_date: '2026-12-31', weekly_off: [0] });
    for (let day = 1; day <= Number(TODAY.slice(8)); day++) {
      const attendance_date = `2026-12-${String(day).padStart(2, '0')}`;
      if (new Date(attendance_date).getUTCDay() === 0) continue;
      await call(instructor, 'PUT', `${iti}/attendance/course-years/${yearId}/daily`, { attendance_date, marks: list.map((t, i) => ({ enrollment_id: t.enrollmentId, status: (t.n * 7 + day * 3 + i) % 13 === 0 ? 'ABSENT' : (t.n + day) % 29 === 0 ? 'LEAVE' : 'PRESENT' })) });
    }
    await formative(yearId, list, [['Learning outcomes, first half', 100, '2026-12-15']]);
  }

  // ---------- Compliance ----------
  const staff = async (code: string, full_name: string, staff_type: string, designation: string, joining_date: string) => (await call(principal, 'POST', `${iti}/compliance/staff`, {
    employee_code: code, full_name, staff_type, designation, joining_date, mobile: String(1100000000 + Number(code.slice(1))), employment_type: 'REGULAR', gender: 'MALE', date_of_birth: '1985-04-12', highest_qualification: 'Diploma (demo)', experience_years: 6,
  })).staffId as number;
  await staff('E001', 'Principal Demo', 'PRINCIPAL', 'Principal', '2016-07-01');
  await staff('E002', 'Accountant Demo', 'OFFICE', 'Accountant', '2019-04-01');
  const teachers: [string, string, string, number[]][] = [
    ['E003', 'Suresh Demo', 'Electrician instructor', [units.electricianA, units.electricianB]], ['E004', 'Mahesh Demo', 'Fitter instructor', [units.fitter]],
    ['E005', 'Kavita Demo', 'COPA instructor', [units.copa, units.dataEntry]], ['E006', 'Dinesh Demo', 'Welder instructor', []],
  ];
  for (const [code, name, designation, own] of teachers) {
    const staffId = await staff(code, name, 'TRADE_INSTRUCTOR', designation, '2020-08-01');
    await call(principal, 'POST', `${iti}/compliance/staff/${staffId}/nims`, { status: 'REGISTERED', on: '2026-05-20', authorized_iti_mis_code: MIS_CODE });
    if (own.length > 0) await call(principal, 'POST', `${iti}/compliance/staff/${staffId}/nims`, { status: 'APPROVED', on: '2026-06-10', iprn: `DEMOIPRN${code}` });
    for (const trade_unit_id of own) {
      const { assignmentId } = await call(principal, 'POST', `${iti}/compliance/staff/${staffId}/assignments`, { trade_unit_id, subject_role: 'TRADE', assigned_from: '2026-06-15' });
      await call(principal, 'PATCH', `${iti}/compliance/assignments/${assignmentId}`, { nims_mapped: true });
    }
  }
  for (const [record_type, title, record_date, valid_until] of [
    ['FIRE_SAFETY_CERTIFICATE', 'Fire safety certificate (demo)', '2026-01-10', '2027-01-09'], ['WATER_QUALITY_TEST', 'Drinking water test (demo)', '2026-05-15', '2026-11-14'],
    ['STRUCTURAL_SAFETY_CERTIFICATE', 'Structural safety certificate (demo)', '2024-07-01', '2029-06-30'], ['EVACUATION_DRILL', 'Evacuation drill (demo)', '2026-10-12', '2027-04-11'],
  ] as const) await call(principal, 'POST', `${iti}/compliance/records`, { record_type, title, record_date, valid_until, issued_by: 'Demo office', file: FILE });
  await call(principal, 'PUT', `${iti}/compliance/gradings`, { academic_session_id: session(2025), grading_score: 6.5, source_reference: 'Dummy data' });
  return person;
}

const { db } = app;
let platformId = 0;
try {
  if (await db.selectFrom('organizations').select('id').where('code', '=', ORG_CODE).executeTakeFirst()) throw new Error('The demo ITI is already in this database');
  // The software seller's side needs a platform login: one for this run only, switched off at the end.
  const email = `demo-loader-${randomBytes(4).toString('hex')}@platform.example`;
  platformId = insertedId(await db.insertInto('users').values({ name: 'Demo loader', email, user_type: 'PLATFORM', password_hash: await hashPassword(password) }).executeTakeFirstOrThrow());
  const count = await makeDemo(await signIn(email));
  console.log(`DEMO ITI is ready with ${count} dummy trainees and applicants. Password of every login: ${password}`);
  for (const login of ['admin', 'principal', 'accountant', 'clerk', 'instructor']) console.log(`  ${login}@iti.example`);
} catch (error) {
  console.error(`Stopped: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  if (platformId) {
    await db.deleteFrom('auth_sessions').where('user_id', '=', platformId).execute();
    await db.updateTable('users').set({ status: 'DISABLED' }).where('id', '=', platformId).execute();
  }
  await app.close();
}
