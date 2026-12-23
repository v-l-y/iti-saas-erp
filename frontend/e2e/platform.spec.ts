import { expect, test } from '@playwright/test';

const platformEmail = process.env.E2E_PLATFORM_EMAIL ?? 'platform@e2e.test';
const platformPassword = process.env.E2E_PLATFORM_PASSWORD ?? 'Platform-pass-2026';

test('platform admin → all organizations → onboard a new organization', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(platformEmail);
  await page.getByLabel('Password').fill(platformPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // A platform admin has no membership, so the app opens the customer list.
  await expect(page).toHaveURL(/\/platform\/organizations$/);
  await expect(page.getByRole('heading', { name: 'All organizations' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'All organizations' })).toBeVisible();

  await page.getByRole('link', { name: 'New organization' }).click();
  await expect(page).toHaveURL(/\/platform\/organizations\/new$/);

  await page.getByLabel('Organization code').fill('e2e-ui-society');
  await page.getByLabel('Legal name').fill('E2E UI Shiksha Society');
  await page.getByLabel('Display name').fill('E2E UI Shiksha Society');
  await page.getByTestId('org-plan').click();
  await page.getByRole('option', { name: /trial/i }).click();
  await page.getByLabel('Administrator email').fill('admin-ui@e2e.test');
  await page.getByRole('button', { name: 'Create organization' }).click();

  const result = page.getByTestId('onboard-result');
  await expect(result).toBeVisible();
  await expect(result.getByText('Organization created (ID')).toBeVisible();
  const inviteLink = page.getByTestId('onboard-invite-link');
  await expect(inviteLink).toBeVisible();
  await expect(inviteLink).toHaveAttribute('href', /\/accept-invitation\?token=/);
  await page.screenshot({ path: 'test-results/platform-onboard-result.png', fullPage: true });

  // The new customer shows up in the list with its plan and status.
  await result.getByRole('link', { name: 'Back to organizations' }).click();
  await expect(page).toHaveURL(/\/platform\/organizations$/);
  const row = page.getByRole('row').filter({ hasText: 'e2e-ui-society' });
  await expect(row).toBeVisible();
  await expect(row.getByRole('cell', { name: 'TRIAL', exact: true }).first()).toBeVisible();

  // Renew it: after a trial the plan has to be chosen, and the customer becomes active.
  await row.getByRole('button', { name: 'Renew' }).click();
  await page.getByTestId('renew-plan').click();
  await page.getByRole('option').first().click();
  await page.getByLabel('Payment reference').fill('NEFT 123');
  await page.screenshot({ path: 'test-results/platform-renew.png', fullPage: true });
  await page.getByTestId('renew-form').getByRole('button', { name: 'Renew' }).click();
  await expect(page.getByText(/is renewed until/)).toBeVisible();
  await expect(row.getByRole('cell', { name: 'ACTIVE', exact: true }).first()).toBeVisible();

  // A paid plan, its invoice, and two payments that complete it.
  const session = await page.request.post('/api/auth/login', { data: { login: platformEmail, password: platformPassword } });
  const plan = await page.request.post('/api/platform/plans', {
    headers: { authorization: `Bearer ${(await session.json()).token}` },
    data: { code: 'E2E-PAID', name: 'E2E Paid', billing_cycle: 'YEARLY', price: 12000, max_institutes: 1 },
  });
  expect(plan.ok(), await plan.text()).toBe(true);
  await row.getByRole('button', { name: 'Renew' }).click();
  await page.getByTestId('renew-plan').click();
  await page.getByRole('option', { name: /E2E Paid/ }).click();
  await page.getByRole('button', { name: 'Issue invoice' }).click();
  const invoice = page.getByTestId('invoice');
  await expect(invoice.getByRole('heading', { name: 'Tax invoice' })).toBeVisible();
  await expect(invoice).toContainText('₹14160.00');
  await expect(invoice).toContainText('CGST 9%');
  await page.screenshot({ path: 'test-results/invoice.png', fullPage: true });
  for (const [amount, message] of [['4160', '₹10000.00 are still open'], ['10000', 'The invoice is paid.']] as const) {
    await page.getByRole('button', { name: 'Record payment' }).click();
    await page.getByTestId('mf-amount').fill(amount);
    await page.getByTestId('mf-reference_number').fill(`NEFT ${amount}`);
    await page.getByTestId('master-form').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(message)).toBeVisible();
  }
  await expect(page.getByTestId('invoice-payments').getByText('Received', { exact: true })).toHaveCount(2);

  // On paper only the invoice is left.
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('link', { name: 'All organizations' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Print' })).toBeHidden();
  await expect(invoice).toBeVisible();
  await page.screenshot({ path: 'test-results/invoice-print.png', fullPage: true });
  await page.emulateMedia({ media: null });

  // Suspend the customer.
  await page.goto('/platform/organizations');
  await row.getByRole('button', { name: 'Status' }).click();
  await page.getByTestId('mf-reason').fill('E2E reason');
  await page.getByTestId('master-form').getByRole('button', { name: 'Save' }).click();
  await expect(row.getByRole('cell', { name: 'SUSPENDED', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/platform-status.png', fullPage: true });
});

test('platform admin → masters → plans, trades, sessions and exam cycles', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(platformEmail);
  await page.getByLabel('Password').fill(platformPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await page.getByRole('link', { name: 'Masters' }).click();
  await expect(page).toHaveURL(/\/platform\/masters$/);
  await expect(page.getByRole('heading', { name: 'Platform masters' })).toBeVisible();
  const plans = page.getByTestId('master-plans');
  await expect(plans).toBeVisible();
  await expect(plans).toContainText('TRIAL');

  await page.getByTestId('tab-trades').click();
  await expect(page.getByTestId('master-trades')).toBeVisible();

  // A new trade goes into the global master and shows up in the table.
  await page.getByTestId('add-trade').click();
  await page.getByTestId('mf-dgt_trade_code').fill('E2E-WLD');
  await page.getByTestId('mf-name').fill('E2E Welder');
  await page.getByTestId('mf-trade_type').click();
  await page.getByRole('option', { name: 'ENGINEERING', exact: true }).click();
  await page.getByTestId('mf-duration_months').click();
  await page.getByRole('option', { name: '12 months', exact: true }).click();
  await page.getByTestId('mf-min_qualification').click();
  await page.getByRole('option', { name: '10th pass', exact: true }).click();
  await page.getByTestId('mf-tenth_subject_rule').click();
  await page.getByRole('option', { name: 'Any subjects', exact: true }).click();
  await page.getByTestId('mf-seats_per_unit').fill('16');
  await page.screenshot({ path: 'test-results/platform-masters-form.png', fullPage: true });
  await page.getByTestId('master-form').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('master-trades')).toContainText('E2E Welder');
  await page.screenshot({ path: 'test-results/platform-masters-saved.png', fullPage: true });

  await page.getByTestId('tab-sessions').click();
  await expect(page.getByTestId('master-sessions')).toBeVisible();

  await page.getByTestId('tab-exam-cycles').click();
  await expect(page.getByTestId('master-plans')).toHaveCount(0);

  // Percentages of a new admission year.
  await page.getByTestId('tab-reservation').click();
  const rules = page.getByTestId('reservation-rules');
  await rules.getByRole('combobox').first().click();
  await page.getByRole('option', { name: /Bihar/ }).click();
  await rules.getByLabel('Admission year').fill('2030');
  await rules.getByLabel('Source order reference *').fill('E2E prospectus 2030');
  await rules.getByLabel(/\(UR\)/).fill('90');
  await expect(rules.getByTestId('reservation-total')).toHaveText('Total: 90%');
  await expect(rules.getByRole('button', { name: 'Save' })).toBeDisabled();
  await rules.getByLabel(/\(SC\)/).fill('10');
  await rules.getByRole('button', { name: 'Save' }).click();
  await expect(rules.getByText('Saved.')).toBeVisible();
  await page.screenshot({ path: 'test-results/platform-reservation.png', fullPage: true });
  await page.screenshot({ path: 'test-results/platform-masters.png', fullPage: true });

  // Rules of a State that has none yet: how it admits, and one more seat category.
  await page.getByTestId('tab-states').click();
  await expect(page.getByTestId('state-list').locator('tbody tr')).toHaveCount(36);
  await page.getByRole('button', { name: 'Open Kerala', exact: true }).click();
  await expect(page.getByTestId('state-policy')).toContainText('Not entered');
  await page.screenshot({ path: 'test-results/platform-state.png', fullPage: true });
  await page.getByTestId('edit-policy').click();
  await page.getByTestId('mf-medical_rule').click();
  await page.getByRole('option', { name: 'All ITIs', exact: true }).click();
  await page.getByTestId('mf-source_reference').fill('E2E prospectus');
  await page.screenshot({ path: 'test-results/platform-state-form.png', fullPage: true });
  await page.getByTestId('master-form').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('state-policy')).toContainText('All ITIs');
  await page.getByRole('button', { name: 'Add seat category' }).click();
  await page.getByTestId('mf-code').fill('E2E-CAT');
  await page.getByTestId('mf-name').fill('E2E category');
  await page.getByTestId('mf-sidh_category').click();
  await page.getByRole('option', { name: 'OBC', exact: true }).click();
  await page.getByTestId('master-form').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('state-categories')).toContainText('E2E-CAT');
});
