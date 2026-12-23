import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { makeSchool, staffPassword } from './school';

async function pick(page: Page, id: string, option: string | RegExp) {
  await page.locator(id).click();
  await page.getByRole('option', { name: option }).click();
}
async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(email);
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/(institutes|dashboard)$/);
}

test('two years of training: admission, makeup, transfer to another ITI and the NTC', async ({ page, request }) => {
  test.setTimeout(120_000);
  // Session 2023-25, so that both years are over.
  const school = await makeSchool(request, 'journey', 'GR10001212', [], 'FITT', 2023);
  const { call, platform, admin, base, tradeId } = school;
  const other = await school.addInstitute('Govt ITI E2E Danapur', 'GR10001313');
  for (const course_year of [1, 2]) {
    for (const [code, name, assessment_type, max_marks, pass_marks] of [['TT', 'Theory', 'TRADE_THEORY', 100, 33], ['TP', 'Practical', 'TRADE_PRACTICAL', 200, 120]] as const) {
      await call('POST', '/platform/trade-subjects', platform, { cts_trade_id: tradeId, course_year, subject_code: `${code}${course_year}`, name: `${name} Y${course_year}`, assessment_type, max_marks, pass_marks });
    }
  }
  const cycle = async (year: number) => (await call('POST', '/platform/exam-cycles', platform, {
    code: `E2E-JRN-${year}`, name: `E2E Mains ${year}`, cycle_type: 'MAINS', eligibility_entry_start: `${year}-06-01`, eligibility_entry_end: `${year}-06-30`, exam_start_date: `${year}-07-10`,
    min_attendance_pct: 80, min_makeup_attendance_pct: 50, cbt_fee_required: false, practical_fee_required: false, source_order_reference: 'E2E order',
  })).cycleId as number;

  /** Exam of one year, once attendance is in order: marks, eligibility, upload and result. */
  async function passYear(year: 1 | 2, iti: string, enrollment_id: number, courseYearId: number, exam_cycle_id: number, declare_eligible = false) {
    await call('PUT', `${iti}/assessment/course-years/${courseYearId}/marks`, admin, { assessment_component: 'Total', max_marks: 100, marks: [{ enrollment_id, marks_obtained: 75 }] });
    await call('POST', `${iti}/exams/eligibility/finalise`, admin, { exam_cycle_id, course_year_id: courseYearId, trainees: [{ enrollment_id, declare_eligible }] });
    await call('POST', `${iti}/exams/eligibility/uploaded`, admin, { exam_cycle_id, course_year_id: courseYearId, enrollment_ids: [enrollment_id] });
    await page.getByRole('link', { name: 'Results and certificates' }).click();
    await pick(page, '#rs-class', new RegExp(`Year ${year}`));
    await pick(page, '#rs-cycle', `E2E Mains ${2023 + year}`);
    await page.getByLabel(`Theory Y${year} Asha Kumari`).fill('60');
    await page.getByLabel(`Practical Y${year} Asha Kumari`).fill('150');
    await page.getByRole('row', { name: /Asha Kumari/ }).getByRole('checkbox').first().check();
    await page.getByLabel('Result date').fill(`${2023 + year}-09-20`);
    await page.getByLabel('Where the result was published').fill('DGT result page');
    await page.getByRole('button', { name: 'Declare result (1)' }).click();
    await expect(page.getByText('Result declared for 1 trainees.')).toBeVisible();
    await expect(page.getByRole('row', { name: /Asha Kumari/ })).toContainText('210 / 300 (70%)');
  }
  const institute = (name: string) => pick(page, '#header-institute', name);

  // Admission on screen: approve, enroll, record the PRN.
  await school.apply('Asha Kumari', '9410000001');
  await signIn(page, 'journey-admin@e2e.test');
  await institute('Govt ITI E2E journey');
  await page.getByRole('link', { name: 'Admissions' }).click();
  await page.getByRole('row', { name: /Asha Kumari/ }).click();
  await page.getByLabel('Admission date').fill('2023-08-20');
  await page.getByLabel('Reason to approve with documents pending').fill('Original marksheet seen');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Documents pending (MARKSHEET): Original marksheet seen').first()).toBeVisible();
  await page.getByRole('link', { name: 'Enrollments' }).click();
  await page.getByRole('button', { name: 'New enrollment' }).click();
  await pick(page, '#enr-admission', /Asha Kumari/);
  await page.getByRole('button', { name: 'Create enrollment' }).click();
  await expect(page.getByText(/Enrollment created/)).toBeVisible();
  const enrollments = async (iti: string) => (await call('GET', `${iti}/enrollments`, admin)).enrollments as { id: number; student_id: number; status: string; prn: string | null; current_course_year: number }[];
  const first = (await enrollments(base))[0]!;
  await page.getByRole('row', { name: /Asha Kumari/ }).click();
  await page.getByLabel('PRN issued').fill('E2EJRN1');
  await page.getByLabel('Consent collected at').fill('2023-09-01T10:00');
  await page.getByRole('button', { name: 'Record verification' }).click();
  await expect(page.getByText('Verification recorded.')).toBeVisible();

  // Year 1: 14 of 20 days, brought to the limit by makeup classes the principal approved.
  const mains2024 = await cycle(2024);
  const year1 = await school.courseYearId(1);
  await call('PUT', `${base}/attendance/course-years/${year1}/monthly`, admin, { month: '2023-10', working_days: 20, trainees: [{ enrollment_id: first.id, present_days: 14 }] });
  const { makeupId } = await call('POST', `${base}/attendance/course-years/${year1}/makeups`, admin, { enrollment_id: first.id, exam_cycle_id: mains2024, makeup_days: 2, from_date: '2024-05-01', to_date: '2024-05-10' });
  await call('PATCH', `${base}/attendance/makeups/${makeupId}`, admin, { status: 'COMPLETED' });
  await passYear(1, base, first.id, year1, mains2024, true);
  for (const iti of [school, other]) await call('POST', `${iti.base}/batches/${iti.batchId}/course-years/2/confirm`, admin, { training_start_date: '2024-09-01', expected_end_date: '2025-08-31' });

  // The family moves in Year 2. The second ITI admits her after the closing date, only because she is a trainee already.
  await other.approve(await other.applyFor(first.student_id, other.batchId, '2024-11-04'), '2024-11-04');
  await page.getByRole('link', { name: 'Enrollments' }).click();
  await page.getByRole('row', { name: /Asha Kumari/ }).click();
  await pick(page, '#tr-admission', /./);
  await page.getByRole('button', { name: 'Transfer', exact: true }).click();
  await expect(page.getByText('A transfer is possible only up to the 25th week of the training year; an exception needs an order')).toBeVisible();
  await page.screenshot({ path: 'test-results/transfer-late.png', fullPage: true });
  await page.getByLabel('DGT order, only after the last date').fill('DGT/E2E/7');
  await page.getByRole('button', { name: 'Transfer', exact: true }).click();
  await expect(page.getByText('Enrollment transferred.')).toBeVisible();
  const second = (await enrollments(other.base))[0]!;
  expect(second).toMatchObject({ status: 'ACTIVE', prn: 'E2EJRN1', current_course_year: 2 });
  expect((await enrollments(base))[0]).toMatchObject({ status: 'TRANSFERRED_OUT', prn: 'E2EJRN1' });

  // Year 2 in the second ITI. Year 1 of the first ITI counts for the NTC.
  await institute('Govt ITI E2E Danapur');
  const year2 = await other.courseYearId(2);
  await call('PUT', `${other.base}/attendance/course-years/${year2}/monthly`, admin, { month: '2024-12', working_days: 20, trainees: [{ enrollment_id: second.id, present_days: 19 }] });
  await passYear(2, other.base, second.id, year2, await cycle(2025));
  await page.getByRole('tab', { name: 'Certificates' }).click();
  const row = page.getByRole('row', { name: /Asha Kumari/ });
  await expect(row).toContainText('NTC possible');
  await page.getByRole('button', { name: 'Add certificate Asha Kumari' }).click();
  await pick(page, '#ct-type', /^NTC$/);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await row.getByRole('button', { name: 'Received' }).click();
  await page.getByLabel('Certificate number').fill('NTC-E2E-JRN');
  await page.getByLabel('Issue date').fill('2025-10-15');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(row).toContainText('Received at the ITI');
  await row.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Mark training as completed (1)' }).click();
  await expect(page.getByText('Training completed for 1 trainees.')).toBeVisible();
  await page.screenshot({ path: 'test-results/journey-ntc.png', fullPage: true });
});

test('no PRN by the cut-off date: the trainee is deactivated, a late PRN brings them back', async ({ page, request }) => {
  const { call, platform, intakeId, enroll, verify } = await makeSchool(request, 'cutoff', 'GR10001414', ['CLERK'], 'ELEC', 2022);
  await enroll('Ravi Ranjan', '9420000001');
  await verify((await enroll('Asha Kumari', '9420000002')).enrollmentId, 'E2ECUT1');
  await call('PATCH', `/platform/intakes/${intakeId}`, platform, { prn_cutoff_date: '2022-12-31', source_order_reference: 'E2E cut-off order', change_reason: 'Cut-off announced' });

  // The same background job that runs on the server.
  const backend = join(import.meta.dirname, '..', '..', 'backend');
  const worker = spawnSync(process.execPath, [join(backend, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'src/cli/worker.ts', '--once'], {
    cwd: backend, encoding: 'utf8', env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: process.env.E2E_WORKER_DATABASE_URL, OUTBOX_DRY_RUN: 'true' },
  });
  expect(worker.status, worker.stderr).toBe(0);
  expect(JSON.parse(worker.stdout.trim().split('\n').at(-1)!).prnCutoff.deactivated).toBe(1);

  await signIn(page, 'cutoff-clerk@e2e.test');
  await page.getByRole('link', { name: 'Enrollments' }).click();
  const ravi = page.getByRole('row', { name: /Ravi Ranjan/ });
  await expect(ravi).toContainText('DEACTIVATED');
  await expect(page.getByRole('row', { name: /Asha Kumari/ })).toContainText('ACTIVE');
  await ravi.click();
  await expect(page.getByText('No PRN issued by the intake cut-off date (2022-12-31)').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/prn-cutoff.png', fullPage: true });
  await page.getByLabel('PRN issued').fill('E2ECUT2');
  await page.getByLabel('Consent collected at').fill('2022-09-01T10:00');
  await page.getByRole('button', { name: 'Record verification' }).click();
  await expect(page.getByText('Verification recorded.')).toBeVisible();
  await expect(page.getByRole('row', { name: /Ravi Ranjan/ })).toContainText('ACTIVE');
});
