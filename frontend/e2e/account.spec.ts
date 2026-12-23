import { expect, test } from '@playwright/test';
import { createConnection, type RowDataPacket } from 'mysql2/promise';
import { makeSchool, staffPassword } from './school';
import { appCode, button, open, pick, row, says, signIn } from './screen';

async function database<T extends RowDataPacket>(sql: string, values: (string | number)[]): Promise<T[]> {
  const db = await createConnection(process.env.E2E_WORKER_DATABASE_URL!);
  try {
    return (await db.query<T[]>(sql, values))[0];
  } finally {
    await db.end();
  }
}

test('a forgotten password, two-step sign-in on and off, a message sent again, data erased', async ({ page, request }) => {
  const school = await makeSchool(request, 'account', 'GR10002601', ['CLERK']);
  await school.addStudent('Pooja Kumari', '9822200101');
  await school.enroll('Asha Kumari', '9822200102');

  await test.step('the clerk forgot the password', async () => {
    const email = 'account-clerk@e2e.test';
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await page.locator('#forgot-login').fill(email);
    await button(page, 'Send link').click();
    await expect(page.getByTestId('reset-sent')).toBeVisible();
    const [mail] = await database<RowDataPacket & { token: string }>("SELECT JSON_UNQUOTE(JSON_EXTRACT(payload, '$.token')) AS token FROM notification_outbox WHERE recipient = ? AND template_code = 'PASSWORD_RESET'", [email]);
    const link = `/reset-password?token=${encodeURIComponent(mail!.token)}`;
    const reset = async (password: string, repeat = password) => {
      await page.goto(link);
      await page.locator('#reset-password').fill(password);
      await page.locator('#reset-repeat').fill(repeat);
      await button(page, 'Save password').click();
    };
    await reset('New-clerk-pass-2026', 'Another-pass-2026');
    await expect(page.getByTestId('form-error')).toBeVisible();
    await reset('New-clerk-pass-2026');
    await expect(page.getByTestId('reset-done')).toBeVisible();
    // The link works once, and the old password not at all.
    await reset('Third-clerk-pass-2026');
    await expect(page.getByTestId('form-error')).toBeVisible();
    await page.goto('/login');
    await page.locator('#login-id').fill(email);
    await page.locator('#login-password').fill(staffPassword);
    await button(page, 'Sign in').click();
    await expect(page.getByTestId('form-error').or(page.getByRole('alert')).first()).toBeVisible();
    await signIn(page, email, 'New-clerk-pass-2026');
    await button(page, 'Log out').click();
  });

  await signIn(page, 'account-admin@e2e.test');
  await test.step('two-step sign-in switched on and off again', async () => {
    await page.getByTitle('My account').click();
    await page.locator('#mfa-password').fill(staffPassword);
    await button(page, 'Turn on').click();
    const secret = (await page.getByTestId('mfa-secret').textContent())!;
    await page.locator('#mfa-code').fill(appCode(secret, -1));
    await button(page, 'Confirm').click();
    await expect(page.getByTestId('mfa-status')).toHaveText('On');
    await page.locator('#mfa-password').fill(staffPassword);
    await page.locator('#mfa-code').fill(appCode(secret));
    await button(page, 'Turn off').click();
    await expect(page.getByTestId('mfa-status')).toHaveText('Off');
  });

  await test.step('a message that failed is sent again', async () => {
    await database(`INSERT INTO notification_outbox (organization_id, institute_id, channel, recipient, template_code, payload, status, attempts, last_error, send_after)
      SELECT organization_id, id, 'SMS', '9822200102', 'FEE_DUE', '{}', 'FAILED', 5, 'Provider was down', UTC_TIMESTAMP() FROM institutes WHERE id = ?`, [school.instituteId]);
    await open(page, 'Messages');
    await button(page, 'Send again').click();
    await says(page, /./);
    await expect(button(page, 'Send again')).toHaveCount(0);
  });

  await test.step('the data of an applicant is erased, the record of a trainee stays', async () => {
    await open(page, 'Students');
    const erase = async (name: string) => {
      await row(page, name).click();
      await button(page, 'Erase data').click();
      await page.locator('#erase-reason').fill('Asked by the family');
      await button(page, 'Erase for ever').click();
    };
    await erase('Asha Kumari');
    await expect(page.getByRole('dialog').getByTestId('form-error')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await erase('Pooja Kumari');
    await says(page, 'The personal data was erased.');
    await expect(row(page, 'Pooja Kumari')).toHaveCount(0);
    await expect(row(page, 'Asha Kumari').first()).toBeVisible();
  });
});

test('an invoice: a payment entered by mistake, a cancelled invoice, and what the customer sees', async ({ page, request, browser }) => {
  const { call, platform, orgPath } = await makeSchool(request, 'billing', 'GR10002602', []);
  await call('POST', '/platform/plans', platform, { code: 'E2E-BILL', name: 'E2E Billing', billing_cycle: 'YEARLY', price: 1000, max_institutes: 1 });
  await call('POST', `/platform${orgPath.replace('orgs', 'organizations')}/invoices`, platform, { plan_code: 'E2E-BILL' });

  await signIn(page, 'platform@e2e.test', 'Platform-pass-2026');
  await open(page, 'Invoices');
  await page.getByTestId('invoices').getByRole('row').filter({ hasText: 'E2E billing Society' }).getByRole('link').click();
  await button(page, 'Record payment').click();
  await page.locator('#mf-amount').fill('500');
  await page.locator('#mf-reference_number').fill('UTR-WRONG');
  await button(page, 'Save').click();
  await expect(button(page, 'Cancel invoice')).toHaveCount(0);
  await row(page, 'UTR-WRONG').getByRole('button', { name: 'Cancel payment' }).click();
  await page.locator('#mf-reason').fill('Money of another customer');
  await button(page, 'Save').click();
  await button(page, 'Cancel invoice').click();
  await page.locator('#mf-reason').fill('Wrong plan');
  await button(page, 'Save').click();
  await expect(button(page, 'Record payment')).toHaveCount(0);
  await page.goto('/platform/invoices');
  await pick(page, 'invoice-status', /VOID|Cancelled/i);
  await expect(page.getByTestId('invoices').getByRole('row').filter({ hasText: 'E2E billing Society' })).toBeVisible();

  const customer = await (await browser.newContext()).newPage();
  await signIn(customer, 'billing-admin@e2e.test');
  await open(customer, 'Organization', 'Organization profile');
  await customer.getByTestId('invoices').getByRole('link').first().click();
  await expect(customer.getByTestId('invoice')).toBeVisible();
  await expect(button(customer, 'Record payment')).toHaveCount(0);
});
