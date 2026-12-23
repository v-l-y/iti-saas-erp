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
  await page.locator('#stu-tenth').click();
  await page.getByRole('option', { name: 'Science and Mathematics' }).click();
  await page.screenshot({ path: 'test-results/student-form.png', fullPage: true });
  await page.getByRole('button', { name: 'Save student' }).click();
  await expect(page.getByText('Student saved.')).toBeVisible();
});
