import { expect, test } from '@playwright/test';
import { makeSchool } from './school';
import { button, open, pick, refuses, row, says, signIn } from './screen';

test('the society sets up: profile, institute, shift, trade unit, batch', async ({ page, request }) => {
  await makeSchool(request, 'setup', 'GR10002101', []);
  await signIn(page, 'setup-admin@e2e.test');

  await open(page, 'Organization', 'Organization profile');
  await button(page, 'Edit profile').click();
  await page.getByLabel('Registration number').fill('SOC/2020/11');
  await page.getByLabel('Contact mobile').fill('12345');
  await button(page, 'Save changes').click();
  await expect(page.getByTestId('form-error').first()).toBeVisible();
  await page.getByLabel('Contact mobile').fill('9876543210');
  await button(page, 'Save changes').click();
  await expect(page.getByText('SOC/2020/11')).toBeVisible();

  await open(page, 'Institutes');
  await row(page, 'GR10002101').getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Short name').fill('ITI Setup');
  await button(page, 'Save changes').click();
  await expect(page).toHaveURL(/\/institutes(\?|$)/);
  await expect(page.getByText('ITI Setup').first()).toBeVisible();

  await open(page, 'Shifts');
  await page.getByLabel('Shift code').fill('S2');
  await page.getByLabel('Shift name').fill('Second');
  await page.getByLabel('Start time').fill('14:00');
  await page.getByLabel('End time').fill('12:00');
  await button(page, 'Add shift').click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await page.getByLabel('End time').fill('19:00');
  await button(page, 'Add shift').click();
  await expect(row(page, 'Second')).toBeVisible();

  await open(page, 'Trade units (ITSU)');
  await button(page, 'Add trade unit').click();
  await pick(page, 'tu-trade', /Computer Operator/);
  await pick(page, 'tu-shift', /Second/);
  await pick(page, 'tu-sidh-shift', /2/);
  await page.getByLabel('Unit number').fill('1');
  await pick(page, 'tu-affiliation-body', /NCVT/);
  await page.getByLabel('Sanctioned seats').fill('24');
  await page.locator('form').getByRole('button', { name: 'Add trade unit' }).click();
  const unit = row(page, /Computer Operator/);
  await expect(unit).toContainText('24');
  await unit.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('ITSU code').fill('ITSU-COPA-1');
  await button(page, 'Save changes').click();
  await expect(unit).toContainText('ITSU-COPA-1');

  await open(page, 'Batches');
  await button(page, 'Add batch').click();
  await pick(page, 'batch-unit', /Computer Operator/);
  await pick(page, 'batch-intake', /2025/);
  await page.getByLabel('Seat capacity').fill('60');
  await button(page, 'Save batch').click();
  await refuses(page, 'CAPACITY');
  await page.getByLabel('Seat capacity').fill('24');
  await button(page, 'Save batch').click();
  await expect(row(page, /Computer Operator/).first()).toBeVisible();
});

test('staff: a role of their own, an invitation, one permission more, and the end of access', async ({ page, request, browser }) => {
  await makeSchool(request, 'staff', 'GR10002102', []);
  await signIn(page, 'staff-admin@e2e.test');

  await open(page, 'Roles', 'Roles and permissions');
  await page.getByTestId('new-role').click();
  await page.getByLabel('Role code').fill('CASHIER');
  await page.getByLabel('Role name').fill('Cashier');
  for (const p of ['institute.view', 'fees.view', 'fees.collect']) await page.getByTestId(`perm-${p}`).click();
  await button(page, 'Save role').click();
  const role = page.getByTestId('custom-roles').getByRole('row').filter({ hasText: 'CASHIER' });
  await expect(role).toBeVisible();
  await role.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Role name').fill('Fee counter');
  await button(page, 'Save role').click();
  await expect(role).toContainText('Fee counter');

  await open(page, 'Staff');
  await button(page, 'Invite staff').click();
  await page.getByLabel('Email', { exact: true }).fill('staff-cashier@e2e.test');
  await pick(page, 'invite-role', /Fee counter/);
  await pick(page, 'invite-institute', /Govt ITI/);
  await button(page, 'Send invitation').click();
  const link = new URL((await page.getByTestId('invite-link').getAttribute('href'))!, page.url());

  // The new person opens the link of the invitation and signs in.
  const cashier = await (await browser.newContext()).newPage();
  await cashier.goto(link.pathname + link.search + link.hash);
  await cashier.getByLabel('Full name').fill('Mina Devi');
  await cashier.getByLabel('Password').fill('short');
  await button(cashier, 'Accept invitation').click();
  await expect(cashier.getByRole('alert').first()).toBeVisible();
  await cashier.getByLabel('Password').fill('Cashier-pass-2026');
  await button(cashier, 'Accept invitation').click();
  await expect(cashier.getByTestId('invitation-accepted')).toBeVisible();
  await signIn(cashier, 'staff-cashier@e2e.test', 'Cashier-pass-2026');
  const menu = cashier.getByRole('navigation');
  await expect(menu.getByRole('link', { name: 'Fee collection' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Students' })).toHaveCount(0);

  // The role is in use, so it stays; this one person may also see the students.
  await open(page, 'Roles', 'Roles and permissions');
  await role.getByRole('button', { name: 'Delete' }).click();
  await role.getByRole('button', { name: 'Confirm delete' }).click();
  await refuses(page, 'ROLE_IN_USE');
  await open(page, 'Staff');
  await row(page, 'Mina Devi').getByRole('link', { name: 'Permissions' }).click();
  await page.locator('#choice-admission\\.view').click();
  await page.getByRole('option', { name: 'Allow' }).click();
  await page.getByTestId('save-overrides').click();
  await says(page, /./);
  await cashier.reload();
  await expect(menu.getByRole('link', { name: 'Students' })).toBeVisible();

  await button(page, 'Back to staff').or(page.getByRole('link', { name: 'Back to staff' })).click();
  await row(page, 'Mina Devi').getByRole('button', { name: 'Revoke' }).click();
  await row(page, 'Mina Devi').getByRole('button', { name: 'Confirm revoke' }).click();
  await expect(row(page, 'Mina Devi')).toContainText('REVOKED');
  await cashier.reload();
  await expect(menu.getByRole('link', { name: 'Fee collection' })).toHaveCount(0);

  // The role stays on record because it was used; a copy that nobody got can go.
  await open(page, 'Roles', 'Roles and permissions');
  await page.getByTestId('new-role').click();
  await page.getByLabel('Role code').fill('SPARE');
  await page.getByLabel('Role name').fill('Spare');
  await page.getByTestId('perm-institute.view').click();
  await button(page, 'Save role').click();
  const spare = page.getByTestId('custom-roles').getByRole('row').filter({ hasText: 'SPARE' });
  await spare.getByRole('button', { name: 'Delete' }).click();
  await spare.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(spare).toHaveCount(0);
  await expect(role).toBeVisible();
});
