import { expect, test } from '@playwright/test';
import { makeSchool } from './school';
import { button, open, pdf, pick, row, says, signIn } from './screen';

test('class: calendar, monthly totals, exam fee, eligibility, result and certificate, each with its correction', async ({ page, request, browser }) => {
  test.setTimeout(120_000);
  const { call, platform, admin, enroll, verify } = await makeSchool(request, 'class', 'GR10002401', ['INSTRUCTOR', 'PRINCIPAL'], 'WELD');
  const trade = (await call('GET', '/masters/trades', admin)).trades.find((t: { dgt_trade_code: string }) => t.dgt_trade_code === 'WELD');
  for (const [subject_code, name, assessment_type, max_marks, pass_marks] of [['TT', 'Trade Theory', 'TRADE_THEORY', 150, 50], ['TP', 'Trade Practical', 'TRADE_PRACTICAL', 250, 150]]) {
    await call('POST', '/platform/trade-subjects', platform, { cts_trade_id: trade.id, course_year: 1, subject_code, name, assessment_type, max_marks, pass_marks });
  }
  await call('POST', '/platform/exam-cycles', platform, {
    code: 'E2E-CLASS-M', name: 'E2E Class Mains', cycle_type: 'MAINS', eligibility_entry_start: '2026-06-01', eligibility_entry_end: '2026-06-30', exam_start_date: '2026-07-10',
    cbt_fee_per_trainee: 213, practical_fee_required: false, source_order_reference: 'E2E order',
  });
  await verify((await enroll('Kiran Kumari', '9500000001')).enrollmentId, 'PRNCLASS1');
  await signIn(page, 'class-instructor@e2e.test');
  const principal = await (await browser.newContext()).newPage();
  await signIn(principal, 'class-principal@e2e.test');

  await test.step('the instructor fills the calendar, makes one day a holiday and takes one out', async () => {
    await open(page, 'Attendance');
    await page.getByRole('tab', { name: 'Working days' }).click();
    await page.getByLabel('From date').fill('2025-10-06');
    await page.getByLabel('To date').fill('2025-10-08');
    await button(page, 'Fill calendar').click();
    await says(page, '3 days added');
    await page.getByLabel('Day type 2025-10-07').click();
    await page.getByRole('option', { name: /holiday/i }).first().click();
    await page.getByLabel('Remarks 2025-10-07').fill('Local festival');
    await button(page, 'Save calendar').click();
    await says(page, /calendar/i);
    await page.reload();
    await page.getByRole('tab', { name: 'Working days' }).click();
    await page.locator('#cal-month').fill('2025-10');
    await expect(page.getByLabel('Remarks 2025-10-07')).toHaveValue('Local festival');
    await button(page, 'Remove 2025-10-08').click();
    await says(page, 'Day removed');
    await expect(row(page, '2025-10-08')).toHaveCount(0);
  });

  await test.step('monthly totals: too many days are refused', async () => {
    await page.getByRole('tab', { name: 'Monthly totals' }).click();
    const loaded = page.waitForResponse(/monthly\?month=2025-11/);
    await page.locator('#mon-month').fill('2025-11');
    await loaded;
    await expect(page.getByLabel('Days present Kiran Kumari')).toHaveValue('');
    await page.getByLabel('Working days in the month').fill('20');
    await page.getByLabel('Days present Kiran Kumari').fill('21');
    await button(page, 'Save totals').click();
    await expect(page.getByTestId('form-error').first()).toBeVisible();
    await page.getByLabel('Days present Kiran Kumari').fill('19');
    await button(page, 'Save totals').click();
    await says(page, 'Attendance saved.');
    await page.getByRole('tab', { name: 'Percentage and makeup' }).click();
    await expect(row(page, 'Kiran Kumari').first()).toContainText('%');
  });

  await test.step('formative marks, then a change of them', async () => {
    await open(page, 'Formative marks');
    await button(page, 'Add component').click();
    await page.getByLabel('Component *').fill('Unit test 1');
    await page.getByLabel('Maximum marks *').fill('50');
    await page.getByLabel('Marks Kiran Kumari').fill('55');
    await button(page, 'Save marks').click();
    await expect(page.getByTestId('form-error').first()).toBeVisible();
    await page.getByLabel('Marks Kiran Kumari').fill('35');
    await button(page, 'Save marks').click();
    await button(page, 'Change Unit test 1').click();
    await page.getByLabel('Marks Kiran Kumari').fill('40');
    await button(page, 'Save marks').click();
    await expect(row(page, 'Kiran Kumari')).toContainText('80%');
  });

  await test.step('the instructor sees the exam pages but cannot change them', async () => {
    await open(page, 'Exam eligibility');
    await page.getByRole('tab', { name: 'Exam fee' }).click();
    await expect(button(page, 'Record fee')).toHaveCount(0);
    await open(page, 'Results and certificates');
    await expect(page.getByRole('button', { name: /Declare result/ })).toHaveCount(0);
  });

  await test.step('exam fee with a proof: seen, removed, entered again', async () => {
    await open(principal, 'Exam eligibility');
    await pick(principal, 'ex-cycle', 'E2E Class Mains');
    await principal.getByRole('tab', { name: 'Exam fee' }).click();
    const payFee = async (reference: string) => {
      await pick(principal, 'fee-type', 'CBT fee');
      await principal.getByLabel('Transaction number *').fill(reference);
      await principal.locator('#fee-who').click({ force: true });
      await principal.getByRole('option', { name: /Kiran Kumari/ }).click();
      await principal.keyboard.press('Escape');
      await principal.locator('#fee-proof').setInputFiles(pdf('proof.pdf'));
      await button(principal, 'Record fee').click();
      await expect(principal.getByRole('cell', { name: reference })).toBeVisible();
    };
    await payFee('SIDH-WRONG');
    const popup = principal.waitForEvent('popup');
    await row(principal, 'SIDH-WRONG').getByRole('button', { name: 'View proof' }).click();
    await (await popup).close();
    await row(principal, 'SIDH-WRONG').getByRole('button', { name: 'Remove entry' }).click();
    await principal.getByLabel('Reason *').fill('Wrong number');
    await button(principal, 'Confirm').click();
    await expect(principal.getByRole('cell', { name: 'SIDH-WRONG' })).toHaveCount(0);
    await payFee('SIDH-RIGHT');
  });

  await test.step('eligibility finalised and uploaded, reopened, and once more', async () => {
    await principal.getByRole('tab', { name: 'Eligibility', exact: true }).click();
    const kiran = row(principal, 'Kiran Kumari');
    const upload = async () => {
      await kiran.getByRole('checkbox').first().check();
      await button(principal, 'Finalise selected (1)').click();
      await says(principal, 'Result saved for 1 trainees.');
      await expect(kiran).toContainText('Finalised on');
      await kiran.getByRole('checkbox').first().check();
      await button(principal, 'Mark as uploaded to SIDH (1)').click();
      await expect(kiran).toContainText('Uploaded to SIDH on');
    };
    await upload();
    await kiran.getByRole('button', { name: 'Reopen' }).click();
    await principal.getByLabel('Reason *').fill('Attendance corrected');
    await button(principal, 'Confirm').click();
    await says(principal, 'Reopened.');
    await expect(kiran.getByRole('button', { name: 'Reopen' })).toHaveCount(0);
    await upload();
  });

  await test.step('marks saved, taken out, declared', async () => {
    await open(principal, 'Results and certificates');
    await pick(principal, 'rs-cycle', 'E2E Class Mains');
    const kiran = row(principal, 'Kiran Kumari');
    const type = async (theory: string) => {
      await principal.getByLabel('Roll number Kiran Kumari').fill('R-101');
      await principal.getByLabel('Trade Theory Kiran Kumari').fill(theory);
      await principal.getByLabel('Trade Practical Kiran Kumari').fill('200');
      await principal.getByLabel('CBT centre').fill('Patna CBT centre');
      await principal.getByLabel('Practical centre').fill('Govt ITI Digha');
      await kiran.getByRole('checkbox').first().check();
    };
    await type('20');
    await button(principal, 'Save marks (1)').click();
    await kiran.getByRole('button', { name: 'Remove entry' }).click();
    await principal.getByLabel('Reason *').fill('Marks of another trainee');
    await button(principal, 'Confirm').click();
    await expect(kiran.getByRole('button', { name: 'Remove entry' })).toHaveCount(0);
    await type('120');
    await principal.getByLabel('Result date').fill('2026-09-15');
    await principal.getByLabel('Where the result was published').fill('DGT result page');
    await button(principal, 'Declare result (1)').click();
    await expect(kiran).toContainText('Pass');
    for (const [marks, order] of [['125', 'DGT/COR/1'], ['122', 'DGT/COR/2']] as const) {
      await kiran.getByRole('button', { name: 'Correct by order' }).click();
      await pick(principal, 'rs-subject', /Trade Theory/);
      await principal.getByLabel('New marks (AB for absent) *').fill(marks);
      await principal.getByLabel('Order number *').fill(order);
      await principal.getByLabel('Reason *', { exact: true }).fill('Re-evaluation');
      await button(principal, 'Confirm').click();
      await says(principal, 'Marks corrected.');
    }
    await kiran.getByRole('button', { name: 'Correct by order' }).click();
    await expect(principal.getByTestId('result-corrections').getByRole('row')).toHaveCount(3);
    await expect(principal.getByTestId('result-corrections')).toContainText('DGT/COR/1');
    await principal.reload();
    await pick(principal, 'rs-cycle', 'E2E Class Mains');
    await expect(principal.getByLabel('CBT centre')).toHaveValue('Patna CBT centre');
  });

  await test.step('marksheet with a scan: seen, then cancelled', async () => {
    await principal.getByRole('tab', { name: 'Certificates' }).click();
    const kiran = row(principal, 'Kiran Kumari');
    await button(principal, 'Add certificate Kiran Kumari').click();
    await pick(principal, 'ct-type', /marksheet/i);
    await principal.getByLabel('Certificate number').fill('MS-1');
    await principal.getByLabel('Issue date').fill('2026-10-01');
    await principal.getByLabel('Received on').fill('2026-10-05');
    await principal.locator('#ct-file').setInputFiles(pdf('marksheet.pdf'));
    await button(principal, 'Confirm').click();
    await expect(kiran).toContainText('MS-1');
    const popup = principal.waitForEvent('popup');
    await kiran.getByRole('button', { name: 'View file' }).click();
    await (await popup).close();
    await kiran.getByRole('button', { name: /^Cancel/ }).click();
    await principal.getByLabel('Reason *').fill('Printed with a wrong name');
    await button(principal, 'Confirm').click();
    await expect(kiran.getByRole('button', { name: /^Cancel/ })).toHaveCount(0);
  });
});
