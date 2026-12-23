import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decideEligibility, type EligibilityFacts, type ExamCycleRules } from '../src/services/eligibility.js';
import { formativeTotal } from '../src/services/formative.js';
import { code, makeTraining } from './class.js';
import { makeWorld, uniq } from './helpers.js';

type Training = Awaited<ReturnType<typeof makeTraining>>;
type Class = Awaited<ReturnType<Training['makeClass']>>;
let w: Awaited<ReturnType<typeof makeWorld>>;
let app: FastifyInstance;
let training: Training;
let ok: Training['ok'];
let cycleId: number;

beforeAll(async () => {
  w = await makeWorld();
  app = w.app;
  training = await makeTraining(w);
  ok = training.ok;
  cycleId = await training.cycle(`EXM-${uniq()}`, '50.00', { cbt_fee_per_trainee: '213.00' });
});
afterAll(async () => { await app?.close(); });

const pdf = { original_name: 'challan.pdf', content_base64: Buffer.from('%PDF-1.4 challan').toString('base64') };

/** Adds the marks, exam and PRN calls to a class. */
async function makeExamClass(size = 2, mode: 'REGULAR' | 'DST' = 'REGULAR') {
  const c = await training.makeClass(size, mode);
  const { courseYears } = await ok('GET', `${c.base}/attendance/course-years`, c.instructor);
  const courseYearId = courseYears[0].id as number;
  const marksUrl = `${c.base}/assessment/course-years/${courseYearId}/marks`;
  const putMarks = (name: string, max: number, marks: (number | null)[], extra: object = {}, token = c.instructor) => w.inject('PUT', marksUrl, token, {
    assessment_component: name, max_marks: max, marks: marks.map((marks_obtained, i) => ({ enrollment_id: c.enrollmentIds[i], marks_obtained })), ...extra,
  });
  const sheet = () => ok('GET', marksUrl, c.instructor);
  const sheetOf = async (i: number) => (await sheet()).trainees.find((t: { enrollment_id: number }) => t.enrollment_id === c.enrollmentIds[i]);
  const payFee = (fee_type: 'CBT' | 'PRACTICAL', who: number[], amount = 213, extra: object = {}, token = c.principal) => w.inject('POST', `${c.base}/exams/fees`, token, {
    exam_cycle_id: cycleId, fee_type, sidh_transaction_ref: `TXN-${uniq()}`, paid_on: '2026-06-05', items: who.map((i) => ({ enrollment_id: c.enrollmentIds[i], amount })), ...extra,
  });
  const attendance = (present: number[]) => ok('PUT', `${c.year}/monthly`, c.instructor, { month: '2025-10', working_days: 20, trainees: present.map((present_days, i) => ({ enrollment_id: c.enrollmentIds[i], present_days })) });
  const givePrn = (i: number) => ok('POST', `${c.base}/enrollments/${c.enrollmentIds[i]}/verification`, c.admin, { method: 'AADHAAR', status: 'VERIFIED', consent_collected_at: '2025-09-01', prn_issued: `PRN${uniq()}` });
  const list = (cycle = cycleId, token = c.principal) => ok('GET', `${c.base}/exams/eligibility?exam_cycle_id=${cycle}&course_year_id=${courseYearId}`, token);
  const of = async (i: number, cycle = cycleId) => (await list(cycle)).trainees.find((t: { enrollment_id: number }) => t.enrollment_id === c.enrollmentIds[i]);
  const finalise = (trainees: object[], cycle = cycleId, token = c.principal) => w.inject('POST', `${c.base}/exams/eligibility/finalise`, token, { exam_cycle_id: cycle, course_year_id: courseYearId, trainees });
  const uploaded = (who: number[], cycle = cycleId) => w.inject('POST', `${c.base}/exams/eligibility/uploaded`, c.principal, { exam_cycle_id: cycle, course_year_id: courseYearId, enrollment_ids: who.map((i) => c.enrollmentIds[i]) });
  return { ...c, courseYearId, marksUrl, putMarks, sheet, sheetOf, payFee, attendance, givePrn, list, of, finalise, uploaded };
}
const me = (c: Class, i: number, extra: object = {}) => ({ enrollment_id: c.enrollmentIds[i], ...extra });

describe('formative assessment', () => {
  it('adds components up, counts a missing mark as missing, and cuts the percentage', async () => {
    const c = await makeExamClass();
    expect((await c.sheetOf(0)).problem).toBe('NO_MARKS');
    expect((await c.putMarks('Unit Test 1', 30, [17.99, 20])).json()).toMatchObject({ saved: 2, removed: 0 });
    expect(await c.sheetOf(0)).toMatchObject({ marks: [17.99], total_marks: 17.99, total_max: 30, pct: 59.96, problem: null });
    // Same component whatever the case; a mark left out is reported, not guessed.
    await c.putMarks('Practical', 70, [70]);
    await c.putMarks('unit test 1', 30, [18]);
    const all = await c.sheet();
    expect(all.components.map((x: { assessment_component: string }) => x.assessment_component)).toEqual(['Unit Test 1', 'Practical']);
    expect(await c.sheetOf(0)).toMatchObject({ total_marks: 88, total_max: 100, pct: 88, problem: null });
    expect(await c.sheetOf(1)).toMatchObject({ marks: [20, null], total_marks: 20, total_max: 100, pct: 20, problem: 'MARKS_MISSING' });
    expect((await c.putMarks('Practical', 70, [null])).json()).toMatchObject({ saved: 0, removed: 1 });
    expect((await c.sheet()).components).toHaveLength(1);
  });

  it('keeps the instructor who assessed a component, from the staff of this institute', async () => {
    const c = await makeExamClass();
    const staff = async (base: string, token: string) => (await ok('POST', `${base}/compliance/staff`, token, { employee_code: 'E1', full_name: 'Sunita Demo', mobile: '9800000001', staff_type: 'TRADE_INSTRUCTOR', designation: 'Instructor', employment_type: 'REGULAR', joining_date: '2020-01-01' })).staffId as number;
    const own = await staff(c.base, c.admin);
    const other = await makeExamClass(1);
    const foreign = await staff(other.base, other.admin);
    expect(code(await c.putMarks('Test', 30, [20], { assessed_by_staff_id: foreign }))).toBe('UNKNOWN_STAFF');
    await c.putMarks('Test', 30, [20, 21], { assessed_by_staff_id: own });
    // Left out: stays as it was.
    await c.putMarks('Test', 30, [22]);
    expect(await c.sheet()).toMatchObject({ assessors: [{ id: own, name: 'Sunita Demo' }], components: [{ assessed_by_staff_id: own }] });
    await c.putMarks('Test', 30, [22], { assessed_by_staff_id: null });
    expect((await c.sheet()).components).toMatchObject([{ assessed_by_staff_id: null }]);
  });

  it('refuses impossible marks, dates, parties and people', async () => {
    const c = await makeExamClass();
    expect(code(await c.putMarks('Test', 30, [31]))).toBe('FA_MARKS_ABOVE_MAX');
    await c.putMarks('Test', 30, [28, 12]);
    // The maximum belongs to the component: lowering it below a mark that stays is refused.
    expect(code(await w.inject('PUT', c.marksUrl, c.instructor, { assessment_component: 'Test', max_marks: 25, marks: [{ enrollment_id: c.enrollmentIds[1], marks_obtained: 12 }] }))).toBe('FA_MARKS_ABOVE_MAX');
    expect((await c.sheetOf(1)).total_max).toBe(30);
    expect((await c.putMarks('Test', 40, [28])).statusCode).toBe(200);
    expect(await c.sheetOf(1)).toMatchObject({ total_marks: 12, total_max: 40 });
    expect(code(await c.putMarks('Test', 40, [28, 12], { assessed_on: '2025-08-01' }))).toBe('ASSESSMENT_DATE_INVALID');
    expect(code(await c.putMarks('Test', 40, [28, 12], { assessed_on: '2999-01-01' }))).toBe('ASSESSMENT_DATE_INVALID');
    expect(code(await c.putMarks('Test', 40, [28], { assessed_by_party: 'INDUSTRY' }))).toBe('INDUSTRY_MARKS_DST_ONLY');
    expect(code(await c.putMarks('Test', 40, [], { marks: [{ enrollment_id: 999999999, marks_obtained: 1 }] }))).toBe('UNKNOWN_TRAINEE');
    expect((await c.putMarks('Test', 40, [30], {}, c.accountant)).statusCode).toBe(403);
    await ok('POST', `${c.base}/enrollments/${c.enrollmentIds[0]}/withdraw`, c.admin, { reason: 'Left the course' });
    expect(code(await c.putMarks('Test', 40, [30]))).toBe('TRAINEE_HAS_LEFT');
  });

  it('weighs the ITI and the industry partner equally in DST', async () => {
    const c = await makeExamClass(1, 'DST');
    await c.putMarks('Practical', 100, [80]);
    expect(await c.sheetOf(0)).toMatchObject({ pct: 40, problem: 'PARTY_MISSING' });
    await c.putMarks('Practical', 50, [20], { assessed_by_party: 'INDUSTRY' });
    // 80% and 40%: 60%, although the marks alone would give 100 of 150.
    expect(await c.sheetOf(0)).toMatchObject({ total_marks: 60, total_max: 100, pct: 60, problem: null });
  });

  it('compares the maximum with the scheme', () => {
    const none = { marks: 0, max: 0 };
    expect(formativeTotal({ ITI: { marks: 90, max: 100 }, INDUSTRY: none }, 0, false, 150)).toMatchObject({ pct: 90, problem: 'SCHEME_MISMATCH' });
    expect(formativeTotal({ ITI: { marks: 90, max: 150 }, INDUSTRY: none }, 0, false, 150)).toMatchObject({ pct: 60, problem: null });
    expect(formativeTotal({ ITI: { marks: 45, max: 75 }, INDUSTRY: { marks: 45, max: 75 } }, 0, true, 150)).toMatchObject({ marks: 90, max: 150, pct: 60, problem: null });
    expect(formativeTotal({ ITI: { marks: 1, max: 3 }, INDUSTRY: { marks: 1, max: 3 } }, 0, true, null)).toMatchObject({ pct: 33.33 });
  });
});

describe('exam fee', () => {
  it('records one payment for many trainees, once each, and not below the CBT fee', async () => {
    const c = await makeExamClass();
    expect((await c.payFee('CBT', [0], 213, {}, c.instructor)).statusCode).toBe(403);
    expect(code(await c.payFee('CBT', [0, 1], 212.99))).toBe('EXAM_FEE_TOO_LOW');
    expect(code(await c.payFee('CBT', [0, 0]))).toBe('DUPLICATE_TRAINEE');
    expect(code(await c.payFee('CBT', [0], 213, { paid_on: '2999-01-01' }))).toBe('PAYMENT_DATE_IN_FUTURE');
    const other = await makeExamClass(1);
    expect(code(await c.payFee('CBT', [], 213, { items: [{ enrollment_id: other.enrollmentIds[0], amount: 213 }] }))).toBe('UNKNOWN_TRAINEE');
    const { paymentId } = (await c.payFee('CBT', [0, 1])).json();
    expect(code(await c.payFee('CBT', [1]))).toBe('EXAM_FEE_ALREADY_PAID');
    const fees = () => ok('GET', `${c.base}/exams/fees?exam_cycle_id=${cycleId}`, c.principal);
    expect((await fees()).payments).toMatchObject([{ total_amount: '426.00', fee_type: 'CBT', has_proof: false, items: [{ amount: '213.00' }, { amount: '213.00' }] }]);
    expect(await c.of(0)).toMatchObject({ cbt_fee_paid: true, practical_fee_paid: false });
    await ok('POST', `${c.base}/exams/fees/${paymentId}/cancel`, c.principal, { reason: 'Wrong transaction number' });
    expect((await fees()).payments).toEqual([]);
    expect((await c.payFee('CBT', [1])).statusCode).toBe(201);
  });

  it('accepts a NIMI deposit only from a Government ITI with proof', async () => {
    const c = await makeExamClass(1);
    const nimi = { payment_channel: 'NIMI_BULK_DEPOSIT' };
    expect(code(await c.payFee('CBT', [0], 213, nimi))).toBe('PROOF_REQUIRED');
    expect(code(await c.payFee('CBT', [0], 213, { ...nimi, proof: { ...pdf, content_base64: Buffer.from('<html>').toString('base64') } }))).toBe('UNSUPPORTED_FILE_TYPE');
    await app.db.updateTable('institutes').set({ ownership: 'PRIVATE' }).where('id', '=', c.instId).execute();
    expect(code(await c.payFee('CBT', [0], 213, { ...nimi, proof: pdf }))).toBe('NIMI_DEPOSIT_GOVT_ONLY');
    await app.db.updateTable('institutes').set({ ownership: 'GOVT' }).where('id', '=', c.instId).execute();
    const { paymentId } = (await c.payFee('CBT', [0], 213, { ...nimi, proof: pdf })).json();
    const link = await ok('GET', `${c.base}/exams/fees/${paymentId}/proof`, c.principal);
    const file = await app.inject({ method: 'GET', url: link.url });
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.body).toBe('%PDF-1.4 challan');
  });
});

describe('exam eligibility', () => {
  it('lists every reason and turns eligible once each is met', async () => {
    const c = await makeExamClass(1);
    expect(await c.of(0)).toMatchObject({ status: 'NOT_ELIGIBLE', reasons: ['ATTENDANCE', 'FA_INCOMPLETE', 'CBT_FEE', 'PRACTICAL_FEE', 'PRN'], saved: null });
    await c.attendance([16]);
    await c.putMarks('Total', 150, [89.99]);
    await c.givePrn(0);
    await c.payFee('CBT', [0]);
    // A State that takes no practical fee: 0 is an entry, not a missing one.
    expect(code(await c.payFee('CBT', [0], 0))).toBe('EXAM_FEE_TOO_LOW');
    expect((await c.payFee('PRACTICAL', [0], 0)).statusCode).toBe(201);
    expect(code(await c.payFee('PRACTICAL', [0], 50))).toBe('EXAM_FEE_ALREADY_PAID');
    expect(await c.of(0)).toMatchObject({ attendance_pct: 80, fa_pct: 59.99, reasons: ['FA'] });
    await c.putMarks('Total', 150, [90]);
    expect(await c.of(0)).toMatchObject({ status: 'ELIGIBLE', reasons: [] });
  });

  it('needs the declaration of the principal after makeup', async () => {
    const c = await makeExamClass(1);
    await c.attendance([14]);
    await c.putMarks('Total', 150, [120]);
    await c.givePrn(0);
    await c.payFee('CBT', [0]);
    await c.payFee('PRACTICAL', [0], 50);
    expect((await c.of(0)).reasons).toEqual(['ATTENDANCE']);
    const { makeupId } = await ok('POST', `${c.year}/makeups`, c.principal, { enrollment_id: c.enrollmentIds[0], exam_cycle_id: cycleId, makeup_days: 2, from_date: '2025-11-01', to_date: '2025-11-10' });
    expect((await c.of(0)).reasons).toEqual(['ATTENDANCE']);
    await ok('PATCH', `${c.base}/attendance/makeups/${makeupId}`, c.principal, { status: 'COMPLETED' });
    expect(await c.of(0)).toMatchObject({ reasons: ['DECLARATION'], needs_declaration: true });
    expect((await c.finalise([me(c, 0, { declare_eligible: true })], cycleId, c.instructor)).statusCode).toBe(403);
    expect((await c.finalise([me(c, 0)])).json().results).toMatchObject([{ status: 'NOT_ELIGIBLE', reasons: ['DECLARATION'] }]);
    expect((await c.finalise([me(c, 0, { declare_eligible: true })])).json().results).toMatchObject([{ status: 'ELIGIBLE_WITH_MAKEUP' }]);
    // Finalising again keeps the declaration.
    expect((await c.finalise([me(c, 0)])).json().results).toMatchObject([{ status: 'ELIGIBLE_WITH_MAKEUP' }]);
    expect(await c.of(0)).toMatchObject({ saved: { status: 'ELIGIBLE_WITH_MAKEUP', attendance_pct: 80, outdated: false } });
  });

  it('locks the marks after upload to SIDH and reopens with a reason', async () => {
    const c = await makeExamClass(2);
    await c.attendance([18, 18]);
    await c.putMarks('Total', 150, [120, 60]);
    await c.givePrn(0);
    await c.givePrn(1);
    const fee = (await c.payFee('CBT', [0, 1])).json();
    await c.payFee('PRACTICAL', [0, 1], 50);
    expect(code(await c.uploaded([0]))).toBe('ELIGIBILITY_NOT_FINALISED');
    await c.finalise([me(c, 0), me(c, 1)]);
    await c.putMarks('Total', 150, [100, 60]);
    expect((await c.of(0)).saved.outdated).toBe(true);
    expect(code(await c.uploaded([0]))).toBe('ELIGIBILITY_OUTDATED');
    await c.finalise([me(c, 0)]);
    expect((await c.uploaded([0, 1])).json().uploaded).toBe(2);

    expect(code(await c.putMarks('Total', 150, [130]))).toBe('FA_LOCKED');
    expect(code(await c.putMarks('Total', 200, [100, 60]))).toBe('FA_LOCKED');
    expect(code(await c.putMarks('Another', 10, [5]))).toBe('FA_LOCKED');
    expect(code(await c.finalise([me(c, 0)]))).toBe('ELIGIBILITY_UPLOADED');
    expect(code(await w.inject('POST', `${c.base}/exams/fees/${fee.paymentId}/cancel`, c.principal, { reason: 'Mistake' }))).toBe('ELIGIBILITY_UPLOADED');

    const [first, second] = [(await c.of(0)).saved, (await c.of(1)).saved];
    const ticket = (id: number, n: string | null) => w.inject('PATCH', `${c.base}/exams/eligibility/${id}`, c.principal, { hall_ticket_number: n });
    expect(code(await ticket(second.id, 'HT-2'))).toBe('HALL_TICKET_NOT_ALLOWED');
    expect((await ticket(first.id, 'HT-1')).statusCode).toBe(200);
    const reopen = (id: number) => w.inject('POST', `${c.base}/exams/eligibility/${id}/reopen`, c.principal, { reason: 'Marks corrected on SIDH' });
    expect(code(await reopen(first.id))).toBe('HALL_TICKET_ISSUED');
    expect((await reopen(second.id)).statusCode).toBe(200);
    expect(code(await reopen(second.id))).toBe('INVALID_STATUS');
    expect((await w.inject('PUT', c.marksUrl, c.instructor, { assessment_component: 'Total', max_marks: 150, marks: [{ enrollment_id: c.enrollmentIds[1], marks_obtained: 95 }] })).statusCode).toBe(200);
    expect((await c.sheetOf(0)).locked).toBe(true);
    // A component added for the rest of the class does not disturb the uploaded trainee.
    await w.inject('PUT', c.marksUrl, c.instructor, { assessment_component: 'Another', max_marks: 10, marks: [{ enrollment_id: c.enrollmentIds[1], marks_obtained: 5 }] });
    expect(await c.sheetOf(0)).toMatchObject({ total_marks: 100, total_max: 150, problem: null });
  });

  it('follows the limits of each exam cycle, and refuses a cycle of another pattern', async () => {
    const c = await makeExamClass(1);
    await c.attendance([14]);
    await c.putMarks('Total', 100, [50]);
    await c.givePrn(0);
    const relaxed = await training.cycle(`EXM-${uniq()}`, null, { min_attendance_pct: '70.00', min_fa_pct: '50.00', cbt_fee_required: 0, practical_fee_required: 0, min_learning_hours: 1200, min_ojt_hours: 150 });
    expect((await c.of(0, relaxed)).reasons).toEqual(['LEARNING_HOURS', 'OJT_HOURS']);
    expect((await c.finalise([me(c, 0, { learning_hours: 1200, ojt_hours: 149 })], relaxed)).json().results).toMatchObject([{ reasons: ['OJT_HOURS'] }]);
    expect((await c.finalise([me(c, 0, { ojt_hours: 150 })], relaxed)).json().results).toMatchObject([{ status: 'ELIGIBLE' }]);
    expect((await c.of(0)).reasons).toEqual(['ATTENDANCE', 'FA', 'CBT_FEE', 'PRACTICAL_FEE']);
    const scheme = await training.cycle(`EXM-${uniq()}`, null, { fa_max_marks: 150 });
    expect(await c.of(0, scheme)).toMatchObject({ fa_problem: 'SCHEME_MISMATCH' });
    const batchTwo = await training.cycle(`EXM-${uniq()}`, null, { training_pattern: 'BATCH_II' });
    expect(code(await w.inject('GET', `${c.base}/exams/eligibility?exam_cycle_id=${batchTwo}&course_year_id=${c.courseYearId}`, c.principal))).toBe('EXAM_CYCLE_NOT_FOR_BATCH');
  });

  it('keeps one organization out of the records of another', async () => {
    const [a, b] = [await makeExamClass(1), await makeExamClass(1)];
    await a.finalise([me(a, 0)]);
    const { saved } = await a.of(0);
    expect((await w.inject('GET', a.marksUrl, b.principal)).statusCode).toBe(403);
    expect((await w.inject('GET', a.marksUrl.replace(a.base, b.base), b.principal)).statusCode).toBe(404);
    expect((await w.inject('PATCH', `${b.base}/exams/eligibility/${saved.id}`, b.principal, { hall_ticket_number: null })).statusCode).toBe(404);
    expect(code(await b.finalise([me(a, 0)]))).toBe('UNKNOWN_TRAINEE');
  });

  it('decides at the exact limits', () => {
    const rules: ExamCycleRules = { id: 1, minAttendancePct: 80, minMakeupPct: 50, minFaPct: 60, faMaxMarks: null, cbtFeeRequired: true, cbtFee: 213, practicalFeeRequired: true, minLearningHours: null, minOjtHours: null };
    const facts: EligibilityFacts = { attendancePct: 80, attendancePctWithMakeup: 80, makeupDays: 0, faPct: 60, faProblem: null, cbtFeePaid: true, practicalFeePaid: true, learningHours: null, ojtHours: null, hasPrn: true, declared: false };
    expect(decideEligibility(rules, facts).status).toBe('ELIGIBLE');
    expect(decideEligibility(rules, { ...facts, cbtFeePaid: false, passedBefore: true })).toEqual({ status: 'NOT_ELIGIBLE', reasons: ['PASSED'] });
    expect(decideEligibility(rules, { ...facts, attendancePct: 79.99, attendancePctWithMakeup: 79.99 }).reasons).toEqual(['ATTENDANCE']);
    expect(decideEligibility(rules, { ...facts, attendancePct: 50, attendancePctWithMakeup: 80, makeupDays: 6, declared: true }).status).toBe('ELIGIBLE_WITH_MAKEUP');
    expect(decideEligibility(rules, { ...facts, attendancePct: 49.99, attendancePctWithMakeup: 80, makeupDays: 6, declared: true }).reasons).toEqual(['ATTENDANCE']);
    expect(decideEligibility({ ...rules, minMakeupPct: null }, { ...facts, attendancePct: 70, attendancePctWithMakeup: 85, makeupDays: 3, declared: true }).reasons).toEqual(['ATTENDANCE']);
  });
});
