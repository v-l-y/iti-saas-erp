import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { addMonths, decideAttempt, decideSubject, ojtGrade, promotedWithBack } from '../src/services/results.js';
import { code, makeTraining } from './class.js';
import { auth, makeWorld, testConfig, uniq } from './helpers.js';

type Training = Awaited<ReturnType<typeof makeTraining>>;
let w: Awaited<ReturnType<typeof makeWorld>>;
let app: FastifyInstance;
let training: Training;
let ok: Training['ok'];
/** Subject ids by code, for Year 1 of a one-year trade of this file. */
const subject: Record<string, number> = {};
let tradeId: number;

beforeAll(async () => {
  w = await makeWorld();
  app = w.app;
  training = await makeTraining(w);
  ok = training.ok;
  tradeId = Number((await app.db.insertInto('cts_trades').values({ dgt_trade_code: `COPA${uniq()}`.slice(0, 20), name: 'Computer Operator', trade_type: 'ENGINEERING', duration_months: 12, min_qualification: '10TH', seats_per_unit: 24 }).executeTakeFirstOrThrow()).insertId);
  for (const [name, assessment_type, max_marks, pass_marks] of [['TT', 'TRADE_THEORY', 150, 50], ['ES', 'EMPLOYABILITY_SKILLS', 50, 17], ['TP', 'TRADE_PRACTICAL', 250, 150], ['FA', 'FORMATIVE', 100, 60], ['OJT', 'OJT_PROJECT', 100, 60]] as const) {
    subject[name] = Number((await app.db.insertInto('trade_subjects').values({ cts_trade_id: tradeId, course_year: 1, subject_code: name, name, assessment_type, max_marks, pass_marks }).executeTakeFirstOrThrow()).insertId);
  }
});
afterAll(async () => { await app?.close(); });

const newCycle = (extra: object = {}) => training.cycle(`RES-${uniq()}`, null, { exam_start_date: '2026-07-10', cbt_fee_required: 0, practical_fee_required: 0, ...extra });

/** A class with marks and attendance that make everyone eligible (Year 1 of a one-year trade). */
async function makeExamClass(size = 2) {
  const c = await training.makeClass(size, 'REGULAR', tradeId);
  const { courseYears } = await ok('GET', `${c.base}/attendance/course-years`, c.instructor);
  const courseYearId = courseYears[0].id as number;
  await ok('PUT', `${c.year}/monthly`, c.instructor, { month: '2025-10', working_days: 20, trainees: c.enrollmentIds.map((enrollment_id) => ({ enrollment_id, present_days: 18 })) });
  await ok('PUT', `${c.base}/assessment/course-years/${courseYearId}/marks`, c.instructor, { assessment_component: 'Total', max_marks: 100, marks: c.enrollmentIds.map((enrollment_id) => ({ enrollment_id, marks_obtained: 72.55 })) });
  for (const e of c.enrollmentIds) await ok('POST', `${c.base}/enrollments/${e}/verification`, c.admin, { method: 'AADHAAR', status: 'VERIFIED', consent_collected_at: '2025-09-01', prn_issued: `PRN${uniq()}` });
  const makeEligible = async (cycle: number) => {
    const at = { exam_cycle_id: cycle, course_year_id: courseYearId };
    await ok('POST', `${c.base}/exams/eligibility/finalise`, c.principal, { ...at, trainees: c.enrollmentIds.map((enrollment_id) => ({ enrollment_id })) });
    await ok('POST', `${c.base}/exams/eligibility/uploaded`, c.principal, { ...at, enrollment_ids: c.enrollmentIds });
  };
  type Marks = Record<string, number | null | 'AB'>;
  const line = (i: number, marks: Marks, extra: object = {}) => ({
    enrollment_id: c.enrollmentIds[i], marks: Object.entries(marks).map(([k, v]) => ({ trade_subject_id: subject[k], marks_obtained: v === 'AB' ? null : v, is_absent: v === 'AB' })), ...extra,
  });
  const save = (cycle: number, trainees: object[], declared: string | null = '2026-09-15', token = c.principal) => w.inject('POST', `${c.base}/exams/results`, token, {
    exam_cycle_id: cycle, course_year_id: courseYearId, trainees, ...(declared ? { result_declared_on: declared, source_reference: 'SIDH result page' } : {}),
  });
  const of = async (i: number, cycle: number) => (await ok('GET', `${c.base}/exams/results?exam_cycle_id=${cycle}&course_year_id=${courseYearId}`, c.instructor)).trainees.find((t: { enrollment_id: number }) => t.enrollment_id === c.enrollmentIds[i]);
  const papers = async (i: number) => (await ok('GET', `${c.base}/exams/certificates?course_year_id=${courseYearId}`, c.instructor)).trainees.find((t: { enrollment_id: number }) => t.enrollment_id === c.enrollmentIds[i]);
  const paper = (i: number, certificate_type: string, extra: object = {}, token = c.principal) => w.inject('POST', `${c.base}/exams/certificates`, token, { enrollment_id: c.enrollmentIds[i], certificate_type, ...extra });
  const post = (path: string, body: object, token = c.principal) => w.inject('POST', `${c.base}/exams${path}`, token, body);
  return { ...c, courseYearId, makeEligible, line, save, of, papers, paper, post };
}
const pass = { TT: 90, ES: 30, TP: 200, OJT: 80 };

describe('first year of a 2-year trade', () => {
  it('is "promoted with back" after a failed Mains, from admission year 2025', () => {
    const failed = { result: 'FAIL', cycleType: 'MAINS' } as const;
    const trade = { courseYears: 2, sessionYear: 2025 };
    expect(promotedWithBack(failed, 1, trade)).toBe(true);
    expect(promotedWithBack(failed, 2, trade)).toBe(false);
    expect(promotedWithBack({ ...failed, cycleType: 'SUPPLEMENTARY' }, 1, trade)).toBe(false);
    expect(promotedWithBack(failed, 1, { ...trade, courseYears: 1 })).toBe(false);
    expect(promotedWithBack(failed, 1, { ...trade, sessionYear: 2024 })).toBe(false);
    expect(promotedWithBack({ ...failed, result: 'PASS' }, 1, trade)).toBe(false);
  });
});

describe('exam results', () => {
  it('decides subjects and attempts at the exact limits', () => {
    const theory = { absent: false, passMarks: 50, source: 'CBT' as const };
    expect(decideSubject({ ...theory, marks: 49 })).toBe('FAIL');
    expect(decideSubject({ ...theory, marks: 50 })).toBe('PASS');
    expect(decideSubject({ ...theory, marks: null })).toBe('ABSENT');
    expect(decideSubject({ marks: null, absent: false, passMarks: 60, source: 'ITI_OJT_PROJECT' })).toBe('PENDING');
    expect(decideAttempt(['PASS', 'PENDING'], [{ result: 'PASS', source: 'CBT' }])).toBe('PENDING');
    expect(decideAttempt(['ABSENT', 'PASS'], [{ result: 'ABSENT', source: 'CBT' }, { result: 'PASS', source: 'ITI_FORMATIVE' }])).toBe('ABSENT');
    expect(decideAttempt(['ABSENT', 'PASS'], [{ result: 'ABSENT', source: 'CBT' }, { result: 'PASS', source: 'PRACTICAL_EXAMINER' }])).toBe('FAIL');
    expect([90, 89.5, 75, 60, 59].map((m) => ojtGrade(m, 100))).toEqual(['A1', 'A', 'A', 'B', 'C']);
    expect(addMonths('2026-08-31', 18)).toBe('2028-02-29');
    expect(addMonths('2026-08-15', 5)).toBe('2027-01-15');
  });

  it('keeps marks as a draft, takes formative marks from the upload, and fixes them once declared', async () => {
    const c = await makeExamClass();
    const cycle = await newCycle();
    expect(code(await c.save(cycle, [c.line(0, pass)]))).toBe('ELIGIBILITY_REQUIRED');
    await c.makeEligible(cycle);
    expect(await c.of(0, cycle)).toMatchObject({ eligible: true, next_attempt_no: 1, formative_marks: { [subject.FA!]: 72.55 }, attempts: [] });
    expect((await c.save(cycle, [c.line(0, pass)], null, c.instructor)).statusCode).toBe(403);
    expect(code(await c.save(cycle, [c.line(0, { TT: 151 })], null))).toBe('MARKS_ABOVE_MAX');
    expect(code(await c.save(cycle, [c.line(0, { FA: 90 })], null))).toBe('FORMATIVE_FROM_ELIGIBILITY');
    expect((await c.save(cycle, [c.line(0, { TT: 80 }, { exam_roll_number: 'R-1' })], null)).json().results).toMatchObject([{ attempt_no: 1, result: 'PENDING' }]);
    await c.post('/results', { exam_cycle_id: cycle, course_year_id: c.courseYearId, cbt_centre_name: 'Govt ITI Digha', practical_centre_name: 'Own ITI', trainees: [c.line(0, {})] }).then((r) => expect(r.statusCode).toBe(200));
    expect(code(await c.save(cycle, [c.line(0, pass)], '2026-07-01'))).toBe('RESULT_DATE_INVALID');
    expect(code(await c.save(cycle, [c.line(0, pass)], '2999-01-01'))).toBe('RESULT_DATE_INVALID');
    expect(code(await w.inject('POST', `${c.base}/exams/results`, c.principal, { exam_cycle_id: cycle, course_year_id: c.courseYearId, result_declared_on: '2026-09-15', trainees: [c.line(0, pass)] }))).toBe('RESULT_REFERENCE_REQUIRED');
    expect((await c.save(cycle, [c.line(0, pass)])).json().results).toMatchObject([{ attempt_no: 1, result: 'PASS' }]);
    // 90 + 30 + 200 + 72.55 of 550, cut to two decimals. The OJT mark is only a grade.
    expect((await c.of(0, cycle)).attempts).toMatchObject([{ attempt_no: 1, exam_roll_number: 'R-1', cbt_centre_name: 'Govt ITI Digha', practical_centre_name: 'Own ITI', result: 'PASS', total_marks: 392.55, max_marks: 550, percentage: 71.37, ojt_grade: 'A' }]);
    expect(code(await c.save(cycle, [c.line(0, { TT: 95 })]))).toBe('RESULT_DECLARED');
    expect((await c.save(cycle, [c.line(0, pass)])).statusCode).toBe(200);
    expect(code(await c.save(await newCycle(), [c.line(0, pass)]))).toBe('ALREADY_PASSED');
  });

  it('waits for OJT marks, and counts a missing practical as absent', async () => {
    const c = await makeExamClass();
    const cycle = await newCycle();
    await c.makeEligible(cycle);
    expect((await c.save(cycle, [c.line(0, { TT: 90, ES: 30, TP: 200 }), c.line(1, { TT: 90, ES: 30, OJT: 80 })])).json().results.map((r: { result: string }) => r.result)).toEqual(['PENDING', 'FAIL']);
    expect((await c.of(1, cycle)).attempts[0].subjects.find((s: { trade_subject_id: number }) => s.trade_subject_id === subject.TP)).toMatchObject({ result: 'ABSENT', marks_obtained: null });
    expect(await c.papers(0)).toMatchObject({ ntc_problem: 'ITI_MARKS_MISSING', years: [{ marksheet_problem: 'ITI_MARKS_MISSING' }] });
    expect(code(await c.paper(0, 'MARKSHEET', { course_year: 1 }))).toBe('ITI_MARKS_MISSING');
    expect((await c.save(cycle, [c.line(0, { OJT: 59 })], null)).json().results).toMatchObject([{ result: 'FAIL' }]);
  });

  it('numbers supplementary attempts, carries passed subjects, and stops after the fourth', async () => {
    const c = await makeExamClass(1);
    const main = await newCycle();
    await c.makeEligible(main);
    await c.save(main, [c.line(0, { ...pass, TT: 49, ES: 'AB' })]);
    const second = await newCycle({ cycle_type: 'SUPPLEMENTARY' });
    expect(await c.of(0, second)).toMatchObject({ next_attempt_no: 2, open_subject_ids: [subject.TT, subject.ES], eligible: false });
    await c.makeEligible(second);
    expect(code(await c.save(second, [c.line(0, { TP: 210 })]))).toBe('SUBJECT_ALREADY_PASSED');
    await c.save(second, [c.line(0, { TT: 60, ES: 5 })]);
    for (const n of [3, 4]) {
      const cycle = await newCycle({ cycle_type: 'SUPPLEMENTARY' });
      await c.makeEligible(cycle);
      expect((await c.save(cycle, [c.line(0, { ES: 16 })])).json().results).toMatchObject([{ attempt_no: n, result: 'FAIL' }]);
    }
    expect(await c.of(0, await newCycle())).toMatchObject({ blocked: 'ATTEMPTS_EXHAUSTED', next_attempt_no: null });
    expect(code(await c.save(await newCycle(), [c.line(0, { ES: 40 })]))).toBe('ATTEMPTS_EXHAUSTED');
  });

  it('refuses an exam after the AITT registration ended, where that limit is set', async () => {
    const c = await makeExamClass(1);
    const late = await newCycle({ exam_start_date: '2026-10-05' });
    await c.makeEligible(late);
    const strict = await buildApp({ ...testConfig(), AITT_REGISTRATION_MONTHS: 1 });
    const post = (url: string, token: string, payload: object) => strict.inject({ method: 'POST', url, headers: auth(token), payload });
    const refused = await post(`${c.base}/exams/results`, c.principal, { exam_cycle_id: late, course_year_id: c.courseYearId, trainees: [c.line(0, pass)] });
    expect(refused.json().error).toMatchObject({ code: 'AITT_REGISTRATION_EXPIRED', details: { expires_on: '2026-09-30' } });
    await post(`${c.base}/enrollments/complete`, c.principal, { enrollment_ids: c.enrollmentIds });
    expect((await app.db.selectFrom('enrollments').select('aitt_registration_expires_on').where('id', '=', c.enrollmentIds[0]!).executeTakeFirstOrThrow()).aitt_registration_expires_on).toBe('2026-09-30');
    await strict.close();
    expect((await c.save(late, [c.line(0, pass)], '2026-11-01')).statusCode).toBe(200);
  });

  it('withholds a result and releases it with a date', async () => {
    const c = await makeExamClass(1);
    const cycle = await newCycle();
    await c.makeEligible(cycle);
    expect((await c.save(cycle, [c.line(0, pass, { withheld: true })])).json().results).toMatchObject([{ result: 'WITHHELD' }]);
    expect(code(await c.paper(0, 'MARKSHEET', { course_year: 1 }))).toBe('RESULT_NOT_DECLARED');
    expect(code(await c.save(await newCycle(), [c.line(0, pass)]))).toBe('PREVIOUS_RESULT_PENDING');
    expect(code(await c.save(cycle, [c.line(0, {}, { withheld: false })], null))).toBe('RESULT_DATE_INVALID');
    expect((await c.save(cycle, [c.line(0, {}, { withheld: false })], '2026-10-01')).json().results).toMatchObject([{ result: 'PASS' }]);
    expect((await c.of(0, cycle)).attempts[0].result_declared_on).toBe('2026-10-01');
  });

  it('corrects a declared mark only with an order, and works out later attempts again', async () => {
    const c = await makeExamClass(1);
    const [main, second] = [await newCycle(), await newCycle()];
    await c.makeEligible(main);
    const [first] = (await c.save(main, [c.line(0, { ...pass, TT: 40, ES: 10 })])).json().results;
    await c.makeEligible(second);
    const draft = (await c.save(second, [c.line(0, { ES: 40 })], null)).json().results[0];
    const correct = (attemptId: number, name: string, marks_obtained: number | null, extra: object = {}) => c.post(`/results/${attemptId}/corrections`, { trade_subject_id: subject[name], marks_obtained, reason: 'Re-evaluation', order_reference: 'DGT/2026/77', ...extra });
    expect(code(await correct(draft.attempt_id, 'ES', 45))).toBe('RESULT_NOT_DECLARED');
    await c.save(second, [c.line(0, { TT: 45, ES: 40 })]);
    expect((await c.of(0, second)).attempts.map((a: { result: string }) => a.result)).toEqual(['FAIL', 'FAIL']);
    expect((await correct(first.attempt_id, 'TT', 55, { order_reference: '' })).statusCode).toBe(422);
    expect((await correct(first.attempt_id, 'TT', 55)).json()).toMatchObject({ subject_result: 'PASS', result: 'FAIL' });
    // Theory now counts from the first attempt and skills from the second: the trainee has passed.
    expect((await c.of(0, second)).attempts.map((a: { result: string }) => a.result)).toEqual(['FAIL', 'PASS']);
    const { corrections } = await ok('GET', `${c.base}/exams/results/${first.attempt_id}/corrections`, c.instructor);
    expect(corrections).toMatchObject([{ old_marks: '40.00', new_marks: '55.00', old_result: 'FAIL', new_result: 'PASS', order_reference: 'DGT/2026/77' }]);
    const { certificateId } = (await c.paper(0, 'MARKSHEET', { course_year: 1 })).json();
    expect(code(await correct(first.attempt_id, 'TT', 60))).toBe('CERTIFICATE_EXISTS');
    await ok('POST', `${c.base}/exams/certificates/${certificateId}/cancel`, c.principal, { reason: 'Marks corrected' });
    expect((await correct(first.attempt_id, 'TT', 60)).statusCode).toBe(200);
  });

  it('removes a wrong draft, and keeps the eligibility closed while marks exist', async () => {
    const c = await makeExamClass(1);
    const cycle = await newCycle();
    await c.makeEligible(cycle);
    const { attempt_id } = (await c.save(cycle, [c.line(0, { TT: 1 })], null)).json().results[0];
    const eligibility = await app.db.selectFrom('exam_eligibility').select('id').where('enrollment_id', '=', c.enrollmentIds[0]!).executeTakeFirstOrThrow();
    const reopen = () => c.post(`/eligibility/${eligibility.id}/reopen`, { reason: 'Correction' });
    expect(code(await reopen())).toBe('RESULT_EXISTS');
    expect((await c.post(`/results/${attempt_id}/remove`, { reason: 'Wrong exam' })).statusCode).toBe(200);
    expect((await c.of(0, cycle)).attempts).toEqual([]);
    expect((await reopen()).statusCode).toBe(200);
    // An exam sat before the ERP was in use has no eligibility here: the reason is asked for instead.
    const [r] = (await c.save(cycle, [c.line(0, { ...pass, FA: 70 }, { without_eligibility_reason: 'Exam before the ERP' })])).json().results;
    expect(r.result).toBe('PASS');
    expect(code(await c.post(`/results/${r.attempt_id}/remove`, { reason: 'Wrong exam' }))).toBe('RESULT_DECLARED');
    const other = await makeExamClass(1);
    expect((await w.inject('POST', `${other.base}/exams/results/${r.attempt_id}/remove`, other.principal, { reason: 'Not mine' })).statusCode).toBe(404);
  });
});

describe('certificates', () => {
  it('follows a marksheet and an NTC from awaited to handed over', async () => {
    const c = await makeExamClass(2);
    const cycle = await newCycle();
    await c.makeEligible(cycle);
    await c.save(cycle, [c.line(0, pass), c.line(1, { ...pass, TT: 10 })]);
    expect(await c.papers(0)).toMatchObject({ ntc_problem: null, years: [{ result: 'PASS', marksheet_problem: null }] });
    expect(code(await c.paper(1, 'NTC'))).toBe('NOT_PASSED');
    expect((await c.paper(1, 'MARKSHEET', { course_year: 1 })).statusCode).toBe(201);
    expect(code(await c.paper(0, 'MARKSHEET', { course_year: 2 }))).toBe('COURSE_YEAR_INVALID');
    expect(code(await c.paper(0, 'NTC', { certificate_number: 'N-1' }))).toBe('CERTIFICATE_NUMBER_AND_DATE');
    expect((await c.paper(0, 'NTC', {}, c.instructor)).statusCode).toBe(403);
    const { certificateId, status } = (await c.paper(0, 'NTC')).json();
    expect(status).toBe('DRAFT');
    expect(code(await c.paper(0, 'NTC'))).toBe('CERTIFICATE_ALREADY_RECORDED');
    const handOver = (id: number, extra: object = {}) => c.post(`/certificates/${id}/hand-over`, { handed_over_to: 'Asha Kumari', handed_over_relation: 'Self', ...extra });
    expect(code(await handOver(certificateId))).toBe('INVALID_STATUS');
    const number = `NTC-${uniq()}`;
    const file = { original_name: 'ntc.pdf', content_base64: Buffer.from('%PDF-1.4 ntc').toString('base64') };
    expect(code(await c.post(`/certificates/${certificateId}/receive`, { certificate_number: number, issue_date: '2026-11-10', received_at: '2026-11-01' }))).toBe('CERTIFICATE_DATE_INVALID');
    expect((await c.post(`/certificates/${certificateId}/receive`, { certificate_number: number, issue_date: '2026-11-10', received_at: '2026-11-20', file })).statusCode).toBe(200);
    const link = await ok('GET', `${c.base}/exams/certificates/${certificateId}/file`, c.principal);
    expect((await app.inject({ method: 'GET', url: link.url })).body).toBe('%PDF-1.4 ntc');
    expect(code(await handOver(certificateId, { handed_over_on: '2026-11-19' }))).toBe('CERTIFICATE_DATE_INVALID');
    expect((await handOver(certificateId, { handed_over_on: '2026-11-21' })).statusCode).toBe(200);
    // Lost: the duplicate carries the same number.
    await ok('POST', `${c.base}/exams/certificates/${certificateId}/cancel`, c.principal, { reason: 'Lost by the trainee' });
    expect((await c.paper(0, 'NTC', { certificate_number: number, issue_date: '2026-11-10' })).json().status).toBe('RECEIVED');
    expect((await c.papers(0)).certificates).toMatchObject([{ status: 'CANCELLED', cancel_reason: 'Lost by the trainee' }, { status: 'RECEIVED', certificate_number: number }]);
  });

  it('completes the training, and writes the own papers of the ITI with a number', async () => {
    const c = await makeExamClass(1);
    const who = { enrollment_ids: [c.enrollmentIds[0]] };
    expect(code(await c.paper(0, 'TC'))).toBe('TRAINEE_NOT_LEFT');
    expect((await c.paper(0, 'BONAFIDE')).json()).toMatchObject({ status: 'ISSUED', certificate_number: expect.stringMatching(/^CERT\/GR\d{8}\/\d{4}-\d{2}\/000001$/) });
    expect((await w.inject('POST', `${c.base}/enrollments/complete`, c.instructor, who)).statusCode).toBe(403);
    await app.db.updateTable('batch_course_years').set({ expected_end_date: '2999-08-31' }).where('batch_id', '=', c.batchId).execute();
    expect(code(await w.inject('POST', `${c.base}/enrollments/complete`, c.principal, who))).toBe('TRAINING_NOT_ENDED');
    await app.db.updateTable('batch_course_years').set({ expected_end_date: '2026-08-31' }).where('batch_id', '=', c.batchId).execute();
    expect((await w.inject('POST', `${c.base}/enrollments/complete`, c.principal, who)).json()).toEqual({ ok: true, completed: 1 });
    expect(code(await w.inject('POST', `${c.base}/enrollments/complete`, c.principal, who))).toBe('INVALID_STATUS');
    expect((await c.paper(0, 'TC')).statusCode).toBe(201);
    // The exam comes after the training: a trainee who completed it can still sit and pass.
    const cycle = await newCycle();
    await c.makeEligible(cycle);
    expect((await c.save(cycle, [c.line(0, pass)])).json().results).toMatchObject([{ result: 'PASS' }]);
  });
});
