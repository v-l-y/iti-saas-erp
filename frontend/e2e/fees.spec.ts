import { expect, test, type Page } from '@playwright/test';
import { makeSchool, staffPassword } from './school';

async function signIn(page: Page, email: string, link: string) {
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(email);
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: link }).click();
}
async function pick(page: Page, id: string, option: string | RegExp) {
  await page.locator(id).click();
  await page.getByRole('option', { name: option }).click();
}

test('a bounced cheque, a waiver and the fee of Year 2', async ({ page, request, browser }) => {
  const { call, admin, orgPath, base, tradeId, enroll, verify } = await makeSchool(request, 'fees', 'GR10002323', ['PRINCIPAL', 'ACCOUNTANT']);
  const tuition = await call('POST', `${orgPath}/fee-heads`, admin, { head_code: 'TUITION', head_name: 'Tuition fee' });
  const structure = await call('POST', `${base}/fee-structures`, admin, {
    cts_trade_id: tradeId, structure_code: 'ELEC', structure_name: 'Electrician fee', effective_from: '2025-04-01',
    items: [{ fee_head_id: tuition.feeHeadId, course_year: 1, amount: 6000 }, { fee_head_id: tuition.feeHeadId, course_year: 2, amount: 4000 }],
  });
  await call('POST', `${base}/fee-structures/${structure.feeStructureId}/activate`, admin);
  const asha = await enroll('Asha Kumari', '9400000001');
  await verify(asha.enrollmentId, 'E2EFEES1');
  const balance = async () => (await call('GET', `${base}/fee-accounts/${asha.feeAccountId}`, admin)).balance.balance as string;
  const accountant = page;
  const principal = await (await browser.newContext()).newPage();

  async function collect(amount: string, method: string, reference: string) {
    await accountant.getByRole('link', { name: 'Fee collection' }).click();
    await accountant.getByRole('button', { name: 'Collect payment' }).click();
    await pick(accountant, '#pay-account', /Asha Kumari/);
    await accountant.getByLabel('Amount *').fill(amount);
    await pick(accountant, '#pay-method', method);
    await accountant.getByLabel('Reference number').fill(reference);
    await accountant.getByRole('button', { name: 'Save payment' }).click();
    await expect(accountant.getByText(/Payment received\. Receipt: /)).toBeVisible();
  }

  // The cheque pays Year 1 in full, and then the bank returns it.
  await signIn(accountant, 'fees-accountant@e2e.test', 'Fee collection');
  await collect('6000', 'CHEQUE', '123456');
  expect(await balance()).toBe('0.00');
  await accountant.getByRole('link', { name: 'Fee approvals' }).click();
  await accountant.getByRole('tab', { name: 'Payment reversals' }).click();
  await accountant.getByRole('button', { name: 'Request reversal' }).click();
  await pick(accountant, '#rv-payment', /CHEQUE/);
  await accountant.getByLabel('Reason *').fill('Cheque returned by the bank');
  await accountant.getByRole('button', { name: 'Submit request' }).click();
  await expect(accountant.getByText('Payment reversal request created.')).toBeVisible();
  await expect(accountant.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  await signIn(principal, 'fees-principal@e2e.test', 'Fee approvals');
  await principal.getByRole('tab', { name: 'Payment reversals' }).click();
  await principal.getByRole('button', { name: 'Approve' }).click();
  await expect(principal.getByText('Payment reversal updated.')).toBeVisible();
  expect(await balance()).toBe('0.00');

  await accountant.reload();
  await accountant.getByRole('tab', { name: 'Payment reversals' }).click();
  await accountant.getByRole('button', { name: 'Execute' }).click();
  await expect(accountant.getByText('Payment reversal updated.')).toBeVisible();
  await expect(accountant.getByRole('cell', { name: 'EXECUTED' })).toBeVisible();
  await accountant.screenshot({ path: 'test-results/cheque-bounced.png', fullPage: true });
  expect(await balance()).toBe('6000.00');

  // A waiver counts only after the principal agrees.
  await accountant.getByRole('tab', { name: 'Waivers' }).click();
  await accountant.getByRole('button', { name: 'Request waiver' }).click();
  await pick(accountant, '#wv-account', /Asha Kumari/);
  await pick(accountant, '#wv-type', 'SCHOLARSHIP');
  await accountant.getByLabel('Amount *').fill('1500');
  await accountant.getByLabel('Reason *').fill('State scholarship');
  await accountant.getByRole('button', { name: 'Submit request' }).click();
  await expect(accountant.getByText('Waiver request created.')).toBeVisible();
  expect(await balance()).toBe('6000.00');
  await principal.getByRole('tab', { name: 'Waivers' }).click();
  await principal.reload();
  await principal.getByRole('button', { name: 'Approve' }).click();
  await expect(principal.getByText('Waiver updated.')).toBeVisible();
  expect(await balance()).toBe('4500.00');
  await collect('4500', 'UPI', 'UPI-Y1');
  expect(await balance()).toBe('0.00');

  // Year 2 begins: the whole batch moves on and is charged once.
  await accountant.getByRole('link', { name: 'Fee accounts' }).click();
  for (const total of ['1', '0']) {
    await accountant.getByRole('button', { name: 'Confirm course year' }).first().click();
    await pick(accountant, '#cy-batch', /./);
    await pick(accountant, '#cy-year', /2/);
    await accountant.getByLabel('Training start date').fill('2026-09-01');
    await accountant.getByLabel('Expected end date').fill('2027-08-31');
    await accountant.locator('form').getByRole('button', { name: 'Confirm course year' }).click();
    await expect(accountant.getByText(new RegExp(`Course year confirmed: .*${total} charges posted`))).toBeVisible();
    expect(await balance()).toBe('4000.00');
  }
  await accountant.getByRole('cell', { name: /Asha Kumari/ }).click();
  await expect(accountant.getByText('Balance: 4000.00')).toBeVisible();
  // Asking once more for one trainee charges nothing twice.
  await accountant.getByRole('button', { name: 'Post Year 2 charges' }).click();
  await expect(accountant.getByText(/Year 2 charges posted: 0 items/)).toBeVisible();
  await expect(accountant.getByText('Balance: 4000.00')).toBeVisible();
  await accountant.screenshot({ path: 'test-results/fee-year2.png', fullPage: true });
  expect((await call('GET', `${base}/enrollments/${asha.enrollmentId}`, admin)).enrollment.current_course_year).toBe(2);
});
