import { expect, test } from '@playwright/test';
import { makeSchool, staffPassword } from './school';

test('the principal sees which documents are missing and approves with a reason', async ({ page, request }) => {
  const { apply } = await makeSchool(request, 'admission', 'GR10005555', ['PRINCIPAL']);
  await apply('Rani Kumari', '9200000001');

  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill('admission-principal@e2e.test');
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/institutes$/);
  await page.goto('/admissions');
  await page.getByRole('row').filter({ hasText: 'Rani Kumari' }).click();

  const marksheet = page.getByTestId('document-checklist').getByRole('row').filter({ hasText: 'MARKSHEET' });
  await expect(marksheet).toContainText('MISSING');
  await page.getByLabel('Admission date').fill('2025-08-20');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByTestId('form-error')).toContainText('DOCUMENTS_PENDING');
  await page.screenshot({ path: 'test-results/admission-documents.png', fullPage: true });

  await page.getByLabel('Reason to approve with documents pending').fill('Original marksheet seen');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Documents pending (MARKSHEET): Original marksheet seen').first()).toBeVisible();

  // The student form has the class 10 subjects and the domicile.
  await page.goto('/students');
  await page.getByRole('row').filter({ hasText: 'Rani Kumari' }).click();
  await page.getByTestId('edit-student').click();
  for (const [field, value] of [['state', 'Bihar'], ['district', 'Patna'], ['category', 'UR']] as const) await expect(page.locator(`#stu-${field}`)).toContainText(value);
  await page.locator('#stu-tenth').click();
  await page.getByRole('option', { name: 'Science and Mathematics' }).click();
  await page.screenshot({ path: 'test-results/student-form.png', fullPage: true });
  await page.getByRole('button', { name: 'Save student' }).click();
  await expect(page.getByText('Student saved.')).toBeVisible();

  // The class 10 result, as on the marksheet.
  const earlier = page.getByTestId('qualifications');
  await earlier.getByRole('button', { name: 'Add examination' }).click();
  await earlier.getByLabel('Board or university').fill('BSEB Patna');
  await earlier.getByLabel('Passing year').fill('2024');
  await earlier.getByLabel('Marks obtained').fill('333');
  await earlier.getByLabel('Maximum marks').fill('500');
  await earlier.getByRole('button', { name: 'Save' }).click();
  const tenth = earlier.getByRole('row').filter({ hasText: 'BSEB Patna' });
  await expect(tenth).toContainText('66.6');
  await tenth.getByRole('button', { name: 'Verify' }).click();
  await expect(tenth).toContainText('VERIFIED');
  await page.screenshot({ path: 'test-results/student-qualification.png', fullPage: true });
});

test('the logo of the institute is uploaded and removed', async ({ page, request }) => {
  const { instituteId } = await makeSchool(request, 'logo', 'GR10005556', []);
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill('logo-admin@e2e.test');
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/login/);
  await page.goto(`/institutes/${instituteId}/edit`);
  const card = page.getByTestId('institute-logo');
  await card.locator('input[type=file]').setInputFiles({
    name: 'logo.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
  });
  const logo = card.getByRole('img', { name: 'Logo of the institute' });
  await expect(logo).toBeVisible();
  // The picture really loads through its signed link.
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  await card.getByRole('button', { name: 'Remove' }).click();
  await expect(logo).toBeHidden();
});

test('the seat matrix shows the seats of each reservation category', async ({ page, request }) => {
  const { enroll } = await makeSchool(request, 'seats', 'GR10001515', ['PRINCIPAL'], 'ELEC', 2026);
  await enroll('Rani Kumari', '9200000011');

  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill('seats-principal@e2e.test');
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Seat matrix' }).click();
  await page.locator('#seat-session').click();
  await page.getByRole('option', { name: /2026/ }).click();
  // 40% of 20 seats are unreserved in the 2026 prospectus.
  const row = page.getByTestId('seat-reservation').getByRole('row', { name: /Electrician/ });
  await expect(row).toContainText('1 of 20');
  await expect(row).toContainText('1 of 8');
  await page.screenshot({ path: 'test-results/seat-reservation.png', fullPage: true });
});
