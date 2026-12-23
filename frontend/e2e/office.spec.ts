import { expect, test } from '@playwright/test';
import { makeSchool } from './school';
import { button, open, pdf, pick, png, refuses, row, says, signIn } from './screen';

test('office: student, documents, admission, enrollment and PRN, with every correction on the way', async ({ page, request, browser }) => {
  test.setTimeout(120_000);
  await makeSchool(request, 'office', 'GR10002201', ['CLERK', 'PRINCIPAL']);
  await signIn(page, 'office-clerk@e2e.test');
  const principal = await (await browser.newContext()).newPage();
  await signIn(principal, 'office-principal@e2e.test');

  await test.step('the clerk enters a student and corrects the record', async () => {
    await open(page, 'Students');
    await button(page, 'Add student').click();
    await button(page, 'Save student').click();
    await expect(page.getByTestId('form-error').first()).toBeVisible();
    for (const [label, value] of [['Full name *', 'Suman Kumari'], ['Father name *', 'Ramesh Prasad'], ['Mother name *', 'Gita Devi'], ['Date of birth *', '2008-03-12'], ['Mobile *', '9300000001'], ['Village / city *', 'Danapur'], ['Address *', 'Ward 4'], ['PIN code *', '801503']]) {
      await page.getByLabel(label!, { exact: true }).fill(value!);
    }
    await pick(page, 'stu-gender', 'FEMALE');
    await pick(page, 'stu-qual', 'Class 10');
    await pick(page, 'stu-tenth', 'Science and Mathematics');
    await pick(page, 'stu-domicile', 'Bihar');
    await pick(page, 'stu-state', 'Bihar');
    await pick(page, 'stu-district', 'Patna');
    await pick(page, 'stu-category', /^UR/);
    await button(page, 'Save student').click();
    await says(page, 'Student created');
    await row(page, 'Suman Kumari').click();
    await page.getByTestId('edit-student').click();
    await page.getByLabel('Name in Hindi').fill('सुमन कुमारी');
    await page.getByLabel('Guardian name').fill('Mohan Prasad');
    await button(page, 'Save student').click();
    await says(page, 'Student saved.');
    await expect(page.getByText('Mohan Prasad')).toBeVisible();
  });

  await test.step('documents and the class 10 result', async () => {
    const upload = async (type: string, file: ReturnType<typeof pdf>) => {
      await pick(page, 'doc-type', type);
      await page.locator('input[type=file]').setInputFiles(file);
      await button(page, 'Upload document').click();
      await expect(row(page, file.name)).toBeVisible();
    };
    await upload('MARKSHEET', pdf('marksheet.pdf'));
    await upload('PHOTO', png('photo.png'));
    await expect(page.getByRole('img', { name: 'Photo of Suman Kumari' })).toBeVisible();
    const popup = page.waitForEvent('popup');
    await row(page, 'photo.png').getByRole('button', { name: 'Open' }).click();
    const picture = await popup;
    expect(picture.url()).toContain('/files/');
    await picture.close();
    await row(page, 'photo.png').getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByRole('img', { name: 'Photo of Suman Kumari' })).toHaveCount(0);
    await row(page, 'marksheet.pdf').getByRole('button', { name: 'Verify' }).click();
    await expect(row(page, 'marksheet.pdf')).toContainText('VERIFIED');

    const earlier = page.getByTestId('qualifications');
    await earlier.getByRole('button', { name: 'Add examination' }).click();
    await earlier.getByLabel('Board or university').fill('BSEB Patna');
    await earlier.getByLabel('Passing year').fill('2024');
    await earlier.getByLabel('Marks obtained').fill('550');
    await earlier.getByLabel('Maximum marks').fill('500');
    await pick(page, 'qual-doc', /marksheet\.pdf/);
    await earlier.getByRole('button', { name: 'Save' }).click();
    await refuses(page, 'MARKS_ABOVE_MAX');
    await earlier.getByLabel('Marks obtained').fill('350');
    await earlier.getByRole('button', { name: 'Save' }).click();
    const tenth = earlier.getByRole('row').filter({ hasText: 'BSEB Patna' });
    await tenth.getByRole('button', { name: 'Edit' }).click();
    await earlier.getByLabel('Marks obtained').fill('355');
    await earlier.getByRole('button', { name: 'Save' }).click();
    await expect(tenth).toContainText('71%');
    await tenth.getByRole('button', { name: 'Remove' }).click();
    await expect(tenth).toHaveCount(0);
  });

  await test.step('the clerk applies, the principal sends back, then approves', async () => {
    await open(page, 'Admissions');
    await button(page, 'Add admission').click();
    await pick(page, 'adm-student', /Suman Kumari/);
    await pick(page, 'adm-batch', /Electrician|ELEC/);
    await pick(page, 'adm-category', /^UR/);
    await pick(page, 'adm-mode', /Merit/i);
    await page.getByLabel('Application date').fill('2025-08-20');
    await button(page, 'Save admission').click();
    await row(page, 'Suman Kumari').click();
    await button(page, 'Edit admission').click();
    await expect(page.locator('#adm-student')).toContainText('Suman Kumari');
    await page.getByTestId('admission-form').getByLabel('Medical fitness date').fill('2025-08-19');
    await button(page, 'Save admission').click();
    await button(page, 'Submit admission').click();
    await expect(row(page, 'Suman Kumari').first()).toContainText('SUBMITTED');
    await expect(button(page, 'Approve')).toHaveCount(0);

    await open(principal, 'Admissions');
    await row(principal, 'Suman Kumari').click();
    await button(principal, 'Mark under review').click();
    await expect(row(principal, 'Suman Kumari').first()).toContainText('UNDER REVIEW');
    await principal.getByLabel('Remarks').fill('Check the category');
    await button(principal, 'Return').click();
    await expect(row(principal, 'Suman Kumari').first()).toContainText('RETURNED');

    await page.reload();
    await row(page, 'Suman Kumari').click();
    await button(page, 'Submit admission').click();
    await principal.reload();
    await row(principal, 'Suman Kumari').click();
    await principal.getByLabel('Admission date').fill('2025-08-21');
    await button(principal, 'Approve').click();
    await expect(row(principal, 'Suman Kumari').first()).toContainText('APPROVED');
  });

  await test.step('the approved applicant does not come; a new application joins', async () => {
    await principal.locator('#adm-cancel-reason').fill('Did not join');
    await button(principal, 'Cancel admission and free the seat').click();
    await expect(row(principal, 'Suman Kumari').first()).toContainText('CANCELLED');
    const apply = async (reason?: string) => {
      await page.reload();
      await button(page, 'Add admission').click();
      await pick(page, 'adm-student', /Suman Kumari/);
      await pick(page, 'adm-batch', /Electrician|ELEC/);
      await pick(page, 'adm-category', /^UR/);
      await pick(page, 'adm-mode', /Merit/i);
      await page.getByLabel('Application date').fill('2025-08-22');
      await page.getByTestId('admission-form').getByLabel('Medical fitness date').fill('2025-08-22');
      await button(page, 'Save admission').click();
      await row(page, 'DRAFT').click();
      await button(page, 'Submit admission').click();
      await expect(row(page, 'SUBMITTED').first()).toBeVisible();
      await principal.reload();
      await row(principal, 'SUBMITTED').click();
      if (reason) {
        await principal.locator('#adm-act-reason').fill(reason);
        await button(principal, 'Reject').click();
        await expect(row(principal, 'REJECTED').first()).toBeVisible();
      } else {
        await principal.getByLabel('Admission date').fill('2025-08-23');
        await button(principal, 'Approve').click();
        await expect(row(principal, 'APPROVED').first()).toBeVisible();
      }
    };
    await apply('Wrong trade');
    await apply();
  });

  await test.step('enrollment, a failed check at SIDH, then the PRN, and leaving', async () => {
    await open(page, 'Enrollments');
    await button(page, 'New enrollment').click();
    await pick(page, 'enr-admission', /Suman Kumari/);
    await button(page, 'Create enrollment').click();
    await expect(row(page, 'Suman Kumari').first()).toContainText('PROVISIONAL');
    await row(page, 'Suman Kumari').first().click();
    await page.getByLabel('Consent collected at').fill('2025-09-01T10:00');
    await pick(page, 'ver-status', /FAILED/i);
    await page.getByLabel('Failure reason').fill('Name differs from Aadhaar');
    await button(page, 'Record verification').click();
    await expect(page.getByText('Name differs from Aadhaar')).toBeVisible();
    await pick(page, 'ver-status', /VERIFIED/i);
    await page.getByLabel('Consent collected at').fill('2025-09-01T10:00');
    await page.getByLabel('PRN issued').fill('PRNOFFICE1');
    await button(page, 'Record verification').click();
    await expect(row(page, 'Suman Kumari').first()).toContainText('ACTIVE');
    await page.getByLabel('Reason *').fill('Family moved');
    await button(page, 'Withdraw').click();
    await expect(row(page, 'Suman Kumari').first()).toContainText('WITHDRAWN');
  });
});
