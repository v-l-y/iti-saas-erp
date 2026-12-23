import { expect, test, type Page } from '@playwright/test';
import { makeSchool, staffPassword } from './school';

async function signIn(page: Page, email: string, link: string) {
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(email);
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: link }).click();
}

test('from formative marks to a hall ticket', async ({ page, request, browser }) => {
  const { call, platform, admin, base, enroll } = await makeSchool(request, 'exam', 'GR10004444', ['PRINCIPAL', 'INSTRUCTOR']);
  await call('POST', '/platform/exam-cycles', platform, {
    code: 'E2E-EXAM-MAINS', name: 'E2E Exam Mains', cycle_type: 'MAINS', eligibility_entry_start: '2026-06-02', eligibility_entry_end: '2026-06-30', cbt_fee_per_trainee: 213, source_order_reference: 'E2E order',
  });
  const people = [['Asha Kumari', '9300000001'], ['Ravi Ranjan', '9300000002']] as const;
  const ids: number[] = [];
  for (const [i, [name, mobile]] of people.entries()) {
    const { enrollmentId } = await enroll(name, mobile);
    ids.push(enrollmentId);
    await call('POST', `${base}/enrollments/${enrollmentId}/verification`, admin, { method: 'AADHAAR', status: 'VERIFIED', consent_collected_at: '2025-09-01', prn_issued: `E2EPRN${i}` });
  }
  const { courseYears } = await call('GET', `${base}/attendance/course-years`, admin);
  await call('PUT', `${base}/attendance/course-years/${courseYears[0].id}/monthly`, admin, { month: '2025-10', working_days: 20, trainees: ids.map((enrollment_id) => ({ enrollment_id, present_days: 18 })) });

  await signIn(page, 'exam-instructor@e2e.test', 'Formative marks');
  await page.getByRole('button', { name: 'Add component' }).click();
  await page.getByLabel('Component *').fill('Practical');
  await page.getByLabel('Maximum marks *').fill('100');
  await page.getByLabel('Marks Asha Kumari').fill('72.5');
  await page.getByLabel('Marks Ravi Ranjan').fill('41');
  await page.screenshot({ path: 'test-results/formative-entry.png', fullPage: true });
  await page.getByRole('button', { name: 'Save marks' }).click();
  await expect(page.getByText('Marks saved.')).toBeVisible();
  await expect(page.getByRole('row', { name: /Asha Kumari/ })).toContainText('72.5%');

  const principal = await (await browser.newContext()).newPage();
  await signIn(principal, 'exam-principal@e2e.test', 'Exam eligibility');
  await principal.locator('#ex-cycle').click();
  await principal.getByRole('option', { name: 'E2E Exam Mains' }).click();
  await expect(principal.getByText('0 of 2 trainees are eligible')).toBeVisible();
  await principal.getByRole('tab', { name: 'Exam fee' }).click();
  for (const [type, ref] of [['CBT fee', 'SIDH-CBT-1'], ['Practical exam fee', 'SIDH-PR-1']] as const) {
    await principal.locator('#fee-type').click();
    await principal.getByRole('option', { name: type, exact: true }).click();
    if (type === 'CBT fee') await expect(principal.getByLabel('Amount per trainee *')).toHaveValue('213');
    else await principal.getByLabel('Amount per trainee *').fill('50');
    await principal.getByLabel('Transaction number *').fill(ref);
    await principal.locator('#fee-who').click({ force: true });
    for (const [name] of people) await principal.getByRole('option', { name: new RegExp(name) }).click();
    await principal.keyboard.press('Escape');
    await principal.getByRole('button', { name: 'Record fee' }).click();
    await expect(principal.getByText('Exam fee recorded.')).toBeVisible();
    await expect(principal.getByRole('cell', { name: ref })).toBeVisible();
  }
  await principal.screenshot({ path: 'test-results/exam-fee.png', fullPage: true });

  await principal.getByRole('tab', { name: 'Eligibility', exact: true }).click();
  await expect(principal.getByText('1 of 2 trainees are eligible')).toBeVisible();
  const asha = principal.getByRole('row', { name: /Asha Kumari/ });
  const ravi = principal.getByRole('row', { name: /Ravi Ranjan/ });
  await expect(ravi).toContainText('Formative marks are low');
  for (const row of [asha, ravi]) await row.getByRole('checkbox').first().check();
  await principal.getByRole('button', { name: 'Finalise selected (2)' }).click();
  await expect(principal.getByText('Result saved for 2 trainees.')).toBeVisible();
  await asha.getByRole('checkbox').first().check();
  await principal.getByRole('button', { name: 'Mark as uploaded to SIDH (1)' }).click();
  await expect(asha).toContainText('Uploaded to SIDH on');
  await principal.getByLabel('Hall ticket number Asha Kumari').fill('HT-2026-1');
  await asha.getByRole('button', { name: 'Save' }).click();
  await expect(principal.getByText('Hall ticket number saved.')).toBeVisible();
  await principal.screenshot({ path: 'test-results/exam-eligibility.png', fullPage: true });

  await page.reload();
  await expect(page.getByRole('row', { name: /Asha Kumari/ })).toContainText('Uploaded, locked');
});
