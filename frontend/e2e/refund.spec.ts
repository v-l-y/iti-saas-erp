import { expect, test, type Page } from '@playwright/test';
import { makeSchool, staffPassword } from './school';

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(email);
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'Fee accounts' })).toBeVisible();
}

test('caution money: the principal settles, the accountant pays', async ({ page, request, browser }) => {
  // One trainee who paid 6000 in full and left after training had begun.
  const { call, admin, orgPath, base, tradeId, enroll } = await makeSchool(request, 'refund', 'GR10007777', ['PRINCIPAL', 'ACCOUNTANT']);
  const tuition = await call('POST', `${orgPath}/fee-heads`, admin, { head_code: 'TUITION', head_name: 'Tuition fee' });
  const caution = await call('POST', `${orgPath}/fee-heads`, admin, { head_code: 'CAUTION', head_name: 'Caution money', is_refundable: true });
  const structure = await call('POST', `${base}/fee-structures`, admin, {
    cts_trade_id: tradeId, structure_code: 'ELEC', structure_name: 'Electrician fee', effective_from: '2025-04-01',
    items: [{ fee_head_id: tuition.feeHeadId, course_year: 1, amount: 5000 }, { fee_head_id: caution.feeHeadId, course_year: 1, amount: 1000 }],
  });
  await call('POST', `${base}/fee-structures/${structure.feeStructureId}/activate`, admin);
  const enrolled = await enroll('Asha Kumari', '9100000001');
  await call('POST', `${base}/fee-payments`, admin, { student_fee_account_id: enrolled.feeAccountId, amount: 6000, payment_method: 'UPI', reference_number: 'UPI-1', idempotency_key: 'e2e-refund-1' });
  await call('POST', `${base}/enrollments/${enrolled.enrollmentId}/withdraw`, admin, { reason: 'Family moved' });

  await signIn(page, 'refund-principal@e2e.test');
  await page.getByRole('link', { name: 'Fee accounts' }).click();
  await page.getByRole('cell', { name: /Asha Kumari/ }).click();
  await page.getByRole('button', { name: 'Check refund' }).click();
  await expect(page.getByText('Training had started: only refundable fee heads are returned.')).toBeVisible();
  await expect(page.getByText('To refund: 1000.00')).toBeVisible();
  await page.screenshot({ path: 'test-results/refund-check.png', fullPage: true });
  await page.locator('#fs-method').click();
  await page.getByRole('option', { name: 'UPI' }).click();
  await page.getByRole('button', { name: 'Settle and approve refund' }).click();
  await expect(page.getByText('Refund of 1000.00 approved.')).toBeVisible();
  await page.screenshot({ path: 'test-results/refund-approved.png', fullPage: true });

  const accountant = await (await browser.newContext()).newPage();
  await signIn(accountant, 'refund-accountant@e2e.test');
  await accountant.getByRole('link', { name: 'Fee approvals' }).click();
  await accountant.getByRole('tab', { name: 'Refunds' }).click();
  await accountant.getByLabel('Payment reference').fill('UPI-REFUND-1');
  await accountant.screenshot({ path: 'test-results/refund-accountant.png', fullPage: true });
  await accountant.getByRole('button', { name: 'Mark paid' }).click();
  await expect(accountant.getByText('Refund updated.')).toBeVisible();
  await expect(accountant.getByRole('cell', { name: 'PAID' })).toBeVisible();
  await accountant.screenshot({ path: 'test-results/refund-paid.png', fullPage: true });
  expect((await call('GET', `${base}/fee-accounts/${enrolled.feeAccountId}`, admin)).balance.balance).toBe('0.00');
});
