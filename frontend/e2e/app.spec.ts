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

test('seat matrix: save seats and instructors of a trade unit', async ({ page, request }) => {
  const seatAdminEmail = 'seat-admin@e2e.test';
  const seatAdminPassword = 'Admin-pass-2026';

  const platformLogin = await request.post(`${apiUrl}/auth/login`, { data: { login: platformEmail, password: platformPassword } });
  expect(platformLogin.ok()).toBeTruthy();
  const platformHeaders = { authorization: `Bearer ${(await platformLogin.json()).token as string}` };

  const states = (await (await request.get(`${apiUrl}/masters/states`, { headers: platformHeaders })).json()).states as IdRow[];
  const bihar = states.find((s) => s.code === 'BR')!;
  const districts = (await (await request.get(`${apiUrl}/masters/districts?state_id=${bihar.id}`, { headers: platformHeaders })).json()).districts as IdRow[];
  const patna = districts.find((d) => d.name === 'Patna')!;

  const onboard = await request.post(`${apiUrl}/platform/organizations`, {
    headers: platformHeaders,
    data: {
      code: 'e2e-seat-society', legal_name: 'E2E Seat Society', display_name: 'E2E Seat Society',
      org_type: 'SOCIETY', state_id: bihar.id, district_id: patna.id, pin_code: '800001',
      plan_code: 'TRIAL', admin: { email: seatAdminEmail },
    },
  });
  expect(onboard.status()).toBe(201);
  const org = (await onboard.json()) as { organizationId: number; invitation: { token?: string } };
  const accept = await request.post(`${apiUrl}/auth/invitations/accept`, {
    data: { token: org.invitation.token, name: 'Seat Admin', password: seatAdminPassword },
  });
  expect(accept.ok()).toBeTruthy();
  const adminToken = (await (await request.post(`${apiUrl}/auth/login`, { data: { login: seatAdminEmail, password: seatAdminPassword } })).json()).token as string;
  const adminHeaders = { authorization: `Bearer ${adminToken}` };

  const institute = await request.post(`${apiUrl}/orgs/${org.organizationId}/institutes`, {
    headers: adminHeaders,
    data: {
      official_name: 'Govt ITI E2E Seat', mis_code: 'GR10008888', ownership: 'GOVT', address_line: 'Main Road',
      village_city: 'Patna', district_id: patna.id, state_id: bihar.id, pin_code: '800001',
    },
  });
  expect(institute.status()).toBe(201);
  const instituteId = ((await institute.json()) as { instituteId: number }).instituteId;
  const base = `${apiUrl}/orgs/${org.organizationId}/institutes/${instituteId}`;

  const shift = await request.post(`${base}/shifts`, {
    headers: adminHeaders, data: { code: 'S1', name: 'Shift 1', start_time: '08:00', end_time: '13:00' },
  });
  expect(shift.status()).toBe(201);
  const trades = (await (await request.get(`${apiUrl}/masters/trades`, { headers: adminHeaders })).json()).trades as { id: number; dgt_trade_code: string }[];
  const electrician = trades.find((t) => t.dgt_trade_code === 'ELEC')!;
  const unit = await request.post(`${base}/trade-units`, {
    headers: adminHeaders,
    data: {
      cts_trade_id: electrician.id, shift_id: ((await shift.json()) as { shiftId: number }).shiftId,
      sidh_shift_no: 1, unit_no: 1, affiliation_body: 'NCVT', sanctioned_seats: 20,
    },
  });
  expect(unit.status()).toBe(201);
  const unitId = ((await unit.json()) as { tradeUnitId: number }).tradeUnitId;

  const session = await request.post(`${apiUrl}/platform/academic-sessions`, {
    headers: platformHeaders, data: { session_year: 2031, session_code: 'E2E31', label: '2031-32' },
  });
  expect(session.status()).toBe(201);

  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(seatAdminEmail);
  await page.getByLabel('Password').fill(seatAdminPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Seat matrix' }).click();
  await expect(page).toHaveURL(/\/seat-matrix$/);
  await expect(page.getByRole('heading', { name: 'Seat matrix' })).toBeVisible();

  await page.getByTestId(`seat-seats-${unitId}`).fill('18');
  await page.getByTestId(`seat-instructors-${unitId}`).fill('2');
  await page.getByTestId('seat-matrix-save').click();
  await expect(page.getByText('Seat matrix saved.')).toBeVisible();
  await expect(page.getByText('Total seats in the matrix: 18')).toBeVisible();
  await page.screenshot({ path: 'test-results/seat-matrix.png', fullPage: true });

  // A reload keeps the saved row.
  await page.reload();
  await expect(page.getByTestId(`seat-seats-${unitId}`)).toHaveValue('18');
  await expect(page.getByTestId(`seat-instructors-${unitId}`)).toHaveValue('2');
});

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
  await page.getByTestId('inst-state').click();
  await page.getByRole('option', { name: 'Bihar', exact: true }).click();
  await page.getByTestId('inst-district').click();
  const patnaOption = page.getByRole('option', { name: 'Patna', exact: true });
  await expect(patnaOption).toBeVisible();
  await patnaOption.click();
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

test('forgotten password: the sign-in page leads to the request form', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email or mobile').fill('nobody@e2e.test');
  await page.screenshot({ path: 'test-results/forgot-password.png' });
  await page.getByRole('button', { name: 'Send link' }).click();
  await expect(page.getByTestId('reset-sent')).toBeVisible();
});
