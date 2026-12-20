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
  await page.getByLabel('Plan').selectOption('TRIAL');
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
});
