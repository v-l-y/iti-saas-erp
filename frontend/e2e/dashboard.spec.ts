import { expect, test } from '@playwright/test';
import { makeSchool, staffPassword } from './school';

test('dashboard of the society, and the automatic messages of an ITI', async ({ page, request }) => {
  const school = await makeSchool(request, 'dash', 'GR10001111', ['PRINCIPAL']);
  await school.enroll('Rani Kumari', '9310000601');
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill('dash-principal@e2e.test');
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByTestId('tile-trainees')).toBeVisible();
  await expect(page.getByTestId('dashboard-institutes').getByRole('row')).toHaveCount(2);
  await page.screenshot({ path: 'test-results/dashboard.png', fullPage: true });
  await page.getByTestId('dashboard-institutes').getByRole('link', { name: /urgent|open/ }).click();
  await expect(page).toHaveURL(/\/compliance$/);

  await page.getByRole('link', { name: 'Messages' }).click();
  const rules = page.getByTestId('notification-rules');
  await rules.getByRole('row').filter({ hasText: 'Fee reminder' }).getByRole('button', { name: 'Change' }).click();
  await page.getByTestId('mf-is_enabled').getByRole('checkbox').check();
  await page.getByTestId('mf-every_days').fill('30');
  await page.getByTestId('master-form').getByRole('button', { name: 'Save' }).click();
  const row = rules.getByRole('row').filter({ hasText: 'Fee reminder' });
  await expect(row.getByText('On', { exact: true })).toBeVisible();
  await expect(row).toContainText('30');
  await page.screenshot({ path: 'test-results/messages.png', fullPage: true });
});
