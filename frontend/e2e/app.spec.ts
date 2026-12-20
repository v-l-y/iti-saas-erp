import { expect, test } from '@playwright/test';

const apiUrl = process.env.E2E_API_URL ?? 'http://127.0.0.1:3100';
const platformEmail = process.env.E2E_PLATFORM_EMAIL ?? 'platform@e2e.test';
const platformPassword = process.env.E2E_PLATFORM_PASSWORD ?? 'Platform-pass-2026';
const adminEmail = 'admin@e2e.test';
const adminPassword = 'Admin-pass-2026';

interface IdRow {
  id: number;
  code?: string;
  name?: string;
}

test('login → create institute', async ({ page, request }) => {
  // Onboard the customer organization through the platform API to keep this test focused on the organization side.
  const platformLogin = await request.post(`${apiUrl}/auth/login`, {
    data: { login: platformEmail, password: platformPassword },
  });
  expect(platformLogin.ok()).toBeTruthy();
  const platformToken = (await platformLogin.json()).token as string;
  const platformHeaders = { authorization: `Bearer ${platformToken}` };

  const statesResponse = await request.get(`${apiUrl}/masters/states`, { headers: platformHeaders });
  expect(statesResponse.ok()).toBeTruthy();
  const bihar = ((await statesResponse.json()).states as IdRow[]).find((s) => s.code === 'BR');
  expect(bihar).toBeTruthy();
  const districtsResponse = await request.get(`${apiUrl}/masters/districts?state_id=${bihar!.id}`, {
    headers: platformHeaders,
  });
  const patna = ((await districtsResponse.json()).districts as IdRow[]).find((d) => d.name === 'Patna');
  expect(patna).toBeTruthy();

  const onboard = await request.post(`${apiUrl}/platform/organizations`, {
    headers: platformHeaders,
    data: {
      code: 'e2e-society',
      legal_name: 'E2E Shiksha Society',
      display_name: 'E2E Shiksha Society',
      org_type: 'SOCIETY',
      state_id: bihar!.id,
      district_id: patna!.id,
      pin_code: '800001',
      plan_code: 'TRIAL',
      admin: { email: adminEmail },
    },
  });
  expect(onboard.status()).toBe(201);
  const { invitation } = (await onboard.json()) as { organizationId: number; invitation: { token?: string } };
  expect(invitation.token).toBeTruthy();

  const accept = await request.post(`${apiUrl}/auth/invitations/accept`, {
    data: { token: invitation.token, name: 'E2E Admin', password: adminPassword },
  });
  expect(accept.ok()).toBeTruthy();

  // Browser: sign in with the new organization administrator account.
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(adminEmail);
  await page.getByLabel('Password').fill(adminPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/institutes$/);
  await expect(page.getByRole('heading', { name: 'Institutes' })).toBeVisible();

  // The token lives in sessionStorage only, never localStorage.
  const storage = await page.evaluate(() => ({
    session: sessionStorage.getItem('iti-saas-erp.token'),
    localToken: Object.keys(localStorage).filter((k) => k.includes('token')),
  }));
  expect(storage.session).toBeTruthy();
  expect(storage.localToken).toHaveLength(0);

  // Create the first institute through the form.
  await page.getByRole('link', { name: 'Add institute' }).click();
  await expect(page).toHaveURL(/\/institutes\/new$/);
  await page.getByLabel('Official name').fill('Govt ITI E2E Patna');
  await page.getByLabel('MIS code').fill('GR10009999');
  await page.getByLabel('Address').fill('Gandhi Maidan, Patna');
  await page.getByLabel('Village / city').fill('Patna');
  await page.getByLabel('State').selectOption({ label: 'Bihar' });
  await expect(page.getByLabel('District').locator('option', { hasText: 'Patna' })).toBeAttached();
  await page.getByLabel('District').selectOption({ label: 'Patna' });
  await page.getByLabel('PIN code').fill('800001');
  await page.getByRole('button', { name: 'Create institute' }).click();

  await expect(page).toHaveURL(/\/institutes\?created=1$/);
  await expect(page.getByText('Institute created.')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Govt ITI E2E Patna' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'GR10009999' })).toBeVisible();

  // Hindi: labels change, data entered by people does not.
  await page.getByTestId('language-toggle').click();
  await expect(page.getByRole('heading', { name: 'संस्थान' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Govt ITI E2E Patna' })).toBeVisible();
  await page.screenshot({ path: 'test-results/institutes-hi.png', fullPage: true });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'संस्थान' })).toBeVisible();
  await page.getByTestId('language-toggle').click();
  await expect(page.getByRole('heading', { name: 'Institutes' })).toBeVisible();
});
