import { expect, test, type Page } from '@playwright/test';
import { makeSchool, staffPassword } from './school';

async function pick(page: Page, id: string, option: string | RegExp) {
  await page.locator(id).click();
  await page.getByRole('option', { name: option }).click();
}

test('from the exam to the marksheet and the NTC', async ({ page, request }) => {
  const { call, platform, admin, base, enroll, courseYearId } = await makeSchool(request, 'results', 'GR10003333', ['PRINCIPAL'], 'COPA');
  const trade = (await call('GET', '/masters/trades', admin)).trades.find((t: { dgt_trade_code: string }) => t.dgt_trade_code === 'COPA');
  for (const [subject_code, name, assessment_type, max_marks, pass_marks] of [
    ['TT', 'Trade Theory', 'TRADE_THEORY', 150, 50], ['TP', 'Trade Practical', 'TRADE_PRACTICAL', 250, 150], ['OJT', 'Project work', 'OJT_PROJECT', 100, 60],
  ]) await call('POST', '/platform/trade-subjects', platform, { cts_trade_id: trade.id, course_year: 1, subject_code, name, assessment_type, max_marks, pass_marks });
  const cycle = async (code: string, name: string, cycle_type: string, exam_start_date: string) => (await call('POST', '/platform/exam-cycles', platform, {
    code, name, cycle_type, eligibility_entry_start: '2026-06-01', eligibility_entry_end: '2026-06-30', exam_start_date, cbt_fee_required: false, practical_fee_required: false, source_order_reference: 'E2E order',
  })).cycleId as number;
  const mains = await cycle('E2E-RES-M', 'E2E Results Mains', 'MAINS', '2026-07-10');
  const supplementary = await cycle('E2E-RES-S', 'E2E Results Supplementary', 'SUPPLEMENTARY', '2026-10-10');

  const ids: number[] = [];
  for (const [i, [name, mobile]] of [['Asha Kumari', '9310000001'], ['Ravi Ranjan', '9310000002']].entries()) {
    const { enrollmentId } = await enroll(name!, mobile!);
    ids.push(enrollmentId);
    await call('POST', `${base}/enrollments/${enrollmentId}/verification`, admin, { method: 'AADHAAR', status: 'VERIFIED', consent_collected_at: '2025-09-01', prn_issued: `E2ERES${i}` });
  }
  const year = await courseYearId();
  await call('PUT', `${base}/attendance/course-years/${year}/monthly`, admin, { month: '2025-10', working_days: 20, trainees: ids.map((enrollment_id) => ({ enrollment_id, present_days: 18 })) });
  await call('PUT', `${base}/assessment/course-years/${year}/marks`, admin, { assessment_component: 'Total', max_marks: 100, marks: ids.map((enrollment_id) => ({ enrollment_id, marks_obtained: 75 })) });
  const makeEligible = async (exam_cycle_id: number, who: number[]) => {
    await call('POST', `${base}/exams/eligibility/finalise`, admin, { exam_cycle_id, course_year_id: year, trainees: who.map((enrollment_id) => ({ enrollment_id })) });
    await call('POST', `${base}/exams/eligibility/uploaded`, admin, { exam_cycle_id, course_year_id: year, enrollment_ids: who });
  };
  await makeEligible(mains, ids);
  await makeEligible(supplementary, [ids[1]!]);

  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill('results-principal@e2e.test');
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Results and certificates' }).click();
  await pick(page, '#rs-cycle', 'E2E Results Mains');
  const [asha, ravi] = ['Asha Kumari', 'Ravi Ranjan'].map((name) => page.getByRole('row', { name: new RegExp(name) })) as [ReturnType<Page['getByRole']>, ReturnType<Page['getByRole']>];
  for (const [name, theory, practical, project] of [['Asha Kumari', '100', '200', '80'], ['Ravi Ranjan', 'ab', '180', '70']] as const) {
    await page.getByLabel(`Trade Theory ${name}`).fill(theory);
    await page.getByLabel(`Trade Practical ${name}`).fill(practical);
    await page.getByLabel(`Project work ${name}`).fill(project);
  }
  for (const row of [asha, ravi]) await row.getByRole('checkbox').first().check();
  await page.getByLabel('Result date').fill('2026-09-15');
  await page.getByLabel('Where the result was published').fill('DGT result page');
  await page.getByRole('button', { name: 'Declare result (2)' }).click();
  await expect(page.getByText('Result declared for 2 trainees.')).toBeVisible();
  // The project marks are a grade of their own, outside the total.
  await expect(asha).toContainText('300 / 400 (75%)');
  await expect(asha).toContainText('OJT or project grade: A');
  await expect(ravi).toContainText('Fail');
  await page.screenshot({ path: 'test-results/results.png', fullPage: true });

  // Ravi sits only the paper that is still open.
  await pick(page, '#rs-cycle', 'E2E Results Supplementary');
  await expect(asha).toContainText('This year is passed already');
  await expect(ravi).toContainText('Supplementary 1');
  await expect(ravi).toContainText('Passed before');
  await page.getByLabel('Trade Theory Ravi Ranjan').fill('49');
  await ravi.getByRole('checkbox').first().check();
  await page.getByLabel('Result date').fill('2026-12-01');
  await page.getByRole('button', { name: 'Declare result (1)' }).click();
  await expect(page.getByText('Result declared for 1 trainees.')).toBeVisible();
  await ravi.getByRole('button', { name: 'Correct by order' }).click();
  await pick(page, '#rs-subject', /Trade Theory/);
  await page.getByLabel('New marks (AB for absent) *').fill('52');
  await page.getByLabel('Order number *').fill('DGT/2026/501');
  await page.getByLabel('Reason *', { exact: true }).fill('Re-evaluation');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Marks corrected. Result: Pass')).toBeVisible();

  await page.getByRole('tab', { name: 'Certificates' }).click();
  await expect(asha).toContainText('NTC possible');
  await page.getByRole('button', { name: 'Add certificate Asha Kumari' }).click();
  await pick(page, '#ct-type', /^NTC$/);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Recorded as awaited.')).toBeVisible();
  await asha.getByRole('button', { name: 'Received' }).click();
  await page.getByLabel('Certificate number').fill('NTC-E2E-1');
  await page.getByLabel('Issue date').fill('2026-11-01');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(asha).toContainText('Received at the ITI');
  await asha.getByRole('button', { name: 'Hand over' }).click();
  await page.getByLabel('Relation to the trainee').fill('Self');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(asha).toContainText('Handed over');
  for (const row of [asha, ravi]) await row.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Mark training as completed (2)' }).click();
  await expect(page.getByText('Training completed for 2 trainees.')).toBeVisible();
  await page.screenshot({ path: 'test-results/certificates.png', fullPage: true });
});
