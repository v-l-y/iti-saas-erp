import { createHmac } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { createConnection } from 'mysql2/promise';
import { makeSchool, staffPassword } from './school';

/** What an authenticator app does (RFC 6238). */
function appCode(secret: string, stepsAhead = 0): string {
  const bits = [...secret.replaceAll(' ', '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + stepsAhead));
  const mac = createHmac('sha1', key).update(counter).digest();
  const at = mac[19]! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function fillSignIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.locator('#login-id').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('two-step sign-in, password again for a sensitive action, and a copy of a person’s data', async ({ page, request }) => {
  const school = await makeSchool(request, 'secure', 'GR10002424', []);
  await school.addStudent('Aman Raj', '9822200001');
  const email = 'secure-admin@e2e.test';
  await fillSignIn(page, email, staffPassword);
  await page.getByTitle('My account').click();
  await page.locator('#mfa-password').fill(staffPassword);
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByTestId('mfa-qr')).toBeVisible();
  await page.screenshot({ path: 'test-results/two-step-setup.png', fullPage: true });
  const secret = (await page.getByTestId('mfa-secret').textContent())!;
  await page.getByLabel('Enter the code that the app shows').fill(appCode(secret, -1));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByTestId('mfa-status')).toHaveText('On');

  await page.getByRole('button', { name: 'Log out' }).click();
  await fillSignIn(page, email, staffPassword);
  await page.getByLabel('Code of your authenticator app').fill(appCode(secret));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();

  // The password was entered long ago: the export asks for it, then goes on by itself.
  const db = await createConnection(process.env.E2E_WORKER_DATABASE_URL!);
  await db.query('UPDATE auth_sessions SET step_up_until = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE user_id = (SELECT id FROM users WHERE email = ?)', [email]);
  await db.end();
  await page.goto('/students');
  await page.getByRole('row', { name: /Aman Raj/ }).click();
  await page.getByRole('button', { name: 'Download all data' }).click();
  await page.locator('#step-up-password').fill(staffPassword);
  await page.getByLabel('Code of your authenticator app').fill(appCode(secret, 1));
  await page.screenshot({ path: 'test-results/password-again.png' });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Confirm' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.json$/);
});
