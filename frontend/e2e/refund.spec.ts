import { expect, test, type Page } from '@playwright/test';

const apiUrl = process.env.E2E_API_URL ?? 'http://127.0.0.1:3100';
const platformEmail = process.env.E2E_PLATFORM_EMAIL ?? 'platform@e2e.test';
const platformPassword = process.env.E2E_PLATFORM_PASSWORD ?? 'Platform-pass-2026';
const staffPassword = 'Staff-pass-2026';

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(email);
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'Fee accounts' })).toBeVisible();
}

test('caution money: the principal settles, the accountant pays', async ({ page, request, browser }) => {
  async function call(method: 'GET' | 'POST', path: string, token: string | null, data?: object) {
    const res = await request.fetch(`${apiUrl}${path}`, { method, data, headers: token ? { authorization: `Bearer ${token}` } : {} });
    expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBeTruthy();
    return res.json();
  }
  const login = async (email: string, password = staffPassword) => (await call('POST', '/auth/login', null, { login: email, password })).token as string;

  // An ITI whose training began in September 2025, with one trainee who paid 6000 in full and then left.
  const platform = await login(platformEmail, platformPassword);
  const bihar = (await call('GET', '/masters/states', platform)).states.find((s: { code: string }) => s.code === 'BR');
  const patna = (await call('GET', `/masters/districts?state_id=${bihar.id}`, platform)).districts.find((d: { name: string }) => d.name === 'Patna');
  const { sessionId } = await call('POST', '/platform/academic-sessions', platform, { session_year: 2025, session_code: 'E2E25', label: '2025-27' });
  const { intakeId } = await call('POST', '/platform/intakes', platform, {
    academic_session_id: sessionId, training_pattern: 'REGULAR', admission_start_date: '2025-06-01', admission_end_date: '2025-10-15',
    training_start_date: '2025-09-01', training_period_end_date: '2026-08-31', age_cutoff_date: '2025-08-17', source_order_reference: 'E2E order', status: 'ACTIVE',
  });
  const org = await call('POST', '/platform/organizations', platform, {
    code: 'e2e-refund', legal_name: 'E2E Refund Society', display_name: 'E2E Refund Society', org_type: 'SOCIETY', plan_code: 'TRIAL', admin: { email: 'refund-admin@e2e.test' },
  });
  await call('POST', '/auth/invitations/accept', null, { token: org.invitation.token, name: 'Refund Admin', password: staffPassword });
  const admin = await login('refund-admin@e2e.test');
  const orgPath = `/orgs/${org.organizationId}`;
  const { instituteId } = await call('POST', `${orgPath}/institutes`, admin, {
    official_name: 'Govt ITI E2E Refund', mis_code: 'GR10007777', ownership: 'GOVT', address_line: 'Main Road', village_city: 'Patna', district_id: patna.id, state_id: bihar.id, pin_code: '800001',
  });
  const base = `${orgPath}/institutes/${instituteId}`;
  for (const role of ['PRINCIPAL', 'ACCOUNTANT']) {
    const invited = await call('POST', `${orgPath}/invitations`, admin, { email: `refund-${role.toLowerCase()}@e2e.test`, role_code: role, institute_id: instituteId });
    await call('POST', '/auth/invitations/accept', null, { token: invited.token, name: `E2E ${role}`, password: staffPassword });
  }
  const trade = (await call('GET', '/masters/trades', admin)).trades.find((t: { dgt_trade_code: string }) => t.dgt_trade_code === 'ELEC');
  const category = (await call('GET', `/masters/reservation-categories?state_id=${bihar.id}`, admin)).categories.find((c: { code: string }) => c.code === 'UR');
  const { shiftId } = await call('POST', `${base}/shifts`, admin, { code: 'S1', name: 'First', start_time: '08:00', end_time: '14:00' });
  const { tradeUnitId } = await call('POST', `${base}/trade-units`, admin, { cts_trade_id: trade.id, shift_id: shiftId, sidh_shift_no: 1, unit_no: 1, affiliation_body: 'NCVT', sanctioned_seats: 20 });
  const { batchId } = await call('POST', `${base}/batches`, admin, { trade_unit_id: tradeUnitId, academic_intake_id: intakeId, seat_capacity: 20 });
  const tuition = await call('POST', `${orgPath}/fee-heads`, admin, { head_code: 'TUITION', head_name: 'Tuition fee' });
  const caution = await call('POST', `${orgPath}/fee-heads`, admin, { head_code: 'CAUTION', head_name: 'Caution money', is_refundable: true });
  const structure = await call('POST', `${base}/fee-structures`, admin, {
    cts_trade_id: trade.id, structure_code: 'ELEC', structure_name: 'Electrician fee', effective_from: '2025-04-01',
    items: [{ fee_head_id: tuition.feeHeadId, course_year: 1, amount: 5000 }, { fee_head_id: caution.feeHeadId, course_year: 1, amount: 1000 }],
  });
  await call('POST', `${base}/fee-structures/${structure.feeStructureId}/activate`, admin);
  const { studentId } = await call('POST', `${orgPath}/students`, admin, {
    home_institute_id: instituteId, full_name: 'Asha Kumari', father_name: 'Ram Kumar', mother_name: 'Sita Devi', date_of_birth: '2008-01-15', gender: 'FEMALE',
    reservation_category_id: category.id, sidh_highest_qualification: '10TH', mobile: '9100000001', address_line: 'Main Road', village_city: 'Patna',
    district_id: patna.id, state_id: bihar.id, pin_code: '800001',
  });
  const { admissionId } = await call('POST', `${base}/admissions`, admin, {
    student_id: studentId, batch_id: batchId, application_date: '2025-08-20', admission_mode: 'MERIT', seat_category_id: category.id, medical_fit_on: '2025-08-20',
  });
  await call('POST', `${base}/admissions/${admissionId}/submit`, admin);
  await call('POST', `${base}/admissions/${admissionId}/approve`, admin, { admission_date: '2025-08-20' });
  const enrolled = await call('POST', `${base}/enrollments`, admin, { admission_id: admissionId });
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
