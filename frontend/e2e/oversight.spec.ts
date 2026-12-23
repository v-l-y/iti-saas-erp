import { expect, test, type Page } from '@playwright/test';
import { makeSchool, staffPassword } from './school';

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(email);
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/login/);
}
const open = (page: Page, link: string) => page.getByRole('navigation').getByRole('link', { name: link, exact: true }).click();
async function pick(page: Page, id: string, option: string | RegExp) {
  await page.locator(id).click();
  await page.getByRole('option', { name: option }).first().click();
}

test('cash drawer, printed receipt, due date, audit log and the SIDH list', async ({ page, request, browser }) => {
  const { call, orgPath, base, admin, tradeId, enroll } = await makeSchool(request, 'oversight', 'GR10001616', ['PRINCIPAL', 'ACCOUNTANT', 'CLERK']);
  const tuition = await call('POST', `${orgPath}/fee-heads`, admin, { head_code: 'TUITION', head_name: 'Tuition fee' });
  const structure = await call('POST', `${base}/fee-structures`, admin, {
    cts_trade_id: tradeId, structure_code: 'ELEC', structure_name: 'Electrician fee', effective_from: '2025-04-01', items: [{ fee_head_id: tuition.feeHeadId, course_year: 1, amount: 5000 }],
  });
  await call('POST', `${base}/fee-structures/${structure.feeStructureId}/activate`, admin);
  await enroll('Asha Kumari', '9320000001');

  await signIn(page, 'oversight-accountant@e2e.test');
  await open(page, 'Fee collection');
  await page.locator('#dr-open').fill('200');
  await page.getByRole('button', { name: 'Open cash drawer' }).click();
  await page.getByRole('button', { name: 'Collect payment' }).click();
  await pick(page, '#pay-account', /Asha Kumari/);
  await page.locator('#pay-amount').fill('1500');
  await pick(page, '#pay-method', 'CASH');
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByText('Expected balance: 1700.00')).toBeVisible();
  await expect(page.getByRole('row', { name: /E2E ACCOUNTANT/ })).toContainText('1700.00');

  await page.getByRole('link', { name: 'View and print receipt' }).first().click();
  const receipt = page.getByTestId('receipt');
  await expect(receipt).toContainText('Rupees One Thousand Five Hundred Only');
  await expect(receipt).toContainText('Govt ITI E2E oversight');
  await expect(receipt).not.toContainText('Duplicate');
  await page.evaluate(() => { window.print = () => {}; });
  await page.getByRole('button', { name: 'Print' }).click();
  await expect(page.getByText('Print count: 1')).toBeVisible();
  await expect(receipt).toContainText('Duplicate');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('navigation')).toBeHidden();
  await page.screenshot({ path: 'test-results/receipt.png' });
  await page.emulateMedia({ media: null });
  await page.getByRole('link', { name: 'Back' }).click();
  await page.locator('#cl-balance').fill('1700');
  await page.getByRole('button', { name: 'Close drawer' }).click();
  await expect(page.getByText('Cash drawer closed. Difference: 0.00')).toBeVisible();

  await open(page, 'Fee accounts');
  await page.getByRole('button', { name: 'Due date of a batch' }).click();
  await pick(page, '#bd-batch', /Electrician|ELEC/);
  await page.locator('#bd-date').fill('2026-01-31');
  await page.locator('#bd-reason').fill('Second instalment');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Due date set for 1 trainees with dues.')).toBeVisible();
  await open(page, 'Fee reports');
  await page.getByRole('tab', { name: 'Defaulters' }).click();
  await expect(page.getByRole('row', { name: /Asha Kumari/ })).toContainText('3500.00');

  const clerk = await (await browser.newContext()).newPage();
  await signIn(clerk, 'oversight-clerk@e2e.test');
  await expect(clerk.getByRole('link', { name: 'Audit log' })).toHaveCount(0);
  await open(clerk, 'Enrollments');
  await clerk.locator('#enr-search').fill('nobody');
  await expect(clerk.getByRole('cell', { name: /Asha Kumari/ })).toHaveCount(0);
  await clerk.locator('#enr-search').fill('asha');
  await expect(clerk.getByRole('cell', { name: /Asha Kumari/ })).toBeVisible();
  await clerk.getByRole('button', { name: 'Check the list' }).click();
  await expect(clerk.getByTestId('sidh-summary')).toContainText('of 1 trainees are ready');

  const principal = await (await browser.newContext()).newPage();
  await signIn(principal, 'oversight-principal@e2e.test');
  await open(principal, 'Audit log');
  await expect(principal.getByTestId('audit-log')).toContainText('Cash drawer closed');
  await principal.locator('#au-q').fill('receipt');
  await principal.getByRole('button', { name: 'Search' }).click();
  await expect(principal.getByTestId('audit-log')).toContainText('Fee receipt printed');
  await expect(principal.getByTestId('audit-log')).not.toContainText('Cash drawer closed');
});
