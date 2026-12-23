import { expect, test } from '@playwright/test';
import { makeSchool } from './school';
import { button, open, pick, refuses, row, says, signIn } from './screen';

/** One society, three States: Bihar from the helper, Delhi with rules of its own, Kerala without any. */
test('all India: one society with ITIs in Bihar, Delhi and Kerala', async ({ page, request }) => {
  test.setTimeout(120_000);
  await makeSchool(request, 'india', 'GR10002501', [], 'COPA');
  await signIn(page, 'india-admin@e2e.test');
  const choose = async (institute: string) => {
    await page.locator('#header-institute').click();
    await page.getByRole('option', { name: institute }).click();
  };

  for (const at of [
    { state: 'Delhi', district: 'New Delhi', name: 'Govt ITI Pusa', mis: 'GR07002501', pin: '110012', student: 'Neha Sharma', mobile: '9600000001', medical: true },
    { state: 'Kerala', district: 'Ernakulam', name: 'Govt ITI Kalamassery', mis: 'GR32002501', pin: '683104', student: 'Anjali Nair', mobile: '9600000002', medical: false },
  ]) {
    await test.step(`${at.state}: the institute with its shift, unit and batch`, async () => {
      await open(page, 'Institutes');
      await page.getByRole('button', { name: 'Add institute' }).or(page.getByRole('link', { name: 'Add institute' })).first().click();
      await page.locator('#inst-official-name').fill(at.name);
      await page.locator('#inst-mis-code').fill(at.mis);
      await pick(page, 'inst-ownership', /GOVT|Government/i);
      await page.locator('#inst-address').fill('Main Road');
      await page.locator('#inst-village-city').fill(at.state);
      await pick(page, 'inst-state', at.state);
      await pick(page, 'inst-district', at.district);
      await page.locator('#inst-pin').fill(at.pin);
      await button(page, 'Create institute').click();
      await expect(row(page, at.mis)).toBeVisible();
      await choose(at.name);
      await open(page, 'Shifts');
      await page.getByLabel('Shift code').fill('S1');
      await page.getByLabel('Shift name').fill('First');
      await page.getByLabel('Start time').fill('08:00');
      await page.getByLabel('End time').fill('14:00');
      await button(page, 'Add shift').click();
      await expect(row(page, 'First')).toBeVisible();
      await open(page, 'Trade units (ITSU)');
      await button(page, 'Add trade unit').click();
      await pick(page, 'tu-trade', /Computer Operator/);
      await pick(page, 'tu-shift', /First/);
      await pick(page, 'tu-sidh-shift', /1/);
      await page.getByLabel('Unit number').fill('1');
      await pick(page, 'tu-affiliation-body', /NCVT/);
      await page.getByLabel('Sanctioned seats').fill('24');
      await page.locator('form').getByRole('button', { name: 'Add trade unit' }).click();
      await open(page, 'Seat matrix');
      await pick(page, 'seat-session', /2025/);
      await page.getByLabel(/^Seats in matrix for Computer Operator/).fill('24');
      await page.getByLabel(/^Approved instructors for Computer Operator/).fill('1');
      await page.getByTestId('seat-matrix-save').click();
      await says(page, /matrix/i);
      await open(page, 'Batches');
      await button(page, 'Add batch').click();
      await pick(page, 'batch-unit', /Computer Operator/);
      await pick(page, 'batch-intake', /2025/);
      await page.getByLabel('Seat capacity').fill('24');
      await button(page, 'Save batch').click();
      await expect(row(page, /Computer Operator/).first()).toBeVisible();
    });

    await test.step(`${at.state}: a student, admission by the rules of the State, enrollment and PRN`, async () => {
      await open(page, 'Students');
      await button(page, 'Add student').click();
      for (const [label, value] of [['Full name *', at.student], ['Father name *', 'Ramesh'], ['Mother name *', 'Gita'], ['Date of birth *', '2007-03-12'], ['Mobile *', at.mobile], ['Village / city *', at.state], ['Address *', 'Ward 4'], ['PIN code *', at.pin]]) {
        await page.getByLabel(label!, { exact: true }).fill(value!);
      }
      await pick(page, 'stu-gender', 'FEMALE');
      await pick(page, 'stu-qual', 'Class 10');
      await pick(page, 'stu-domicile', at.state);
      await pick(page, 'stu-state', at.state);
      await pick(page, 'stu-district', at.district);
      await pick(page, 'stu-category', /^OBC/);
      await button(page, 'Save student').click();
      await says(page, 'Student created');

      await open(page, 'Admissions');
      await button(page, 'Add admission').click();
      await pick(page, 'adm-student', new RegExp(at.student));
      await pick(page, 'adm-batch', /Computer Operator|COPA/);
      await pick(page, 'adm-category', /^OBC/);
      // The counselling of Bihar is offered only in Bihar.
      await page.locator('#adm-mode').click();
      await expect(page.getByRole('option', { name: /ITICAT/ })).toHaveCount(0);
      await page.getByRole('option', { name: /Merit/i }).click();
      await page.getByLabel('Application date').fill('2025-08-20');
      await button(page, 'Save admission').click();
      await row(page, at.student).click();
      await button(page, 'Submit admission').click();
      const approve = async () => {
        await page.getByLabel('Admission date').fill('2025-08-21');
        await page.locator('#adm-act-missing').fill('Originals seen');
        await button(page, 'Approve').click();
      };
      await approve();
      if (at.medical) {
        await refuses(page, 'MEDICAL_FITNESS_REQUIRED');
        await page.locator('#adm-act-medical').fill('2025-08-20');
        await button(page, 'Approve').click();
      }
      await expect(row(page, at.student).first()).toContainText('APPROVED');

      await open(page, 'Enrollments');
      await button(page, 'New enrollment').click();
      await pick(page, 'enr-admission', new RegExp(at.student));
      await button(page, 'Create enrollment').click();
      await row(page, at.student).first().click();
      await page.getByLabel('Consent collected at').fill('2025-09-01T10:00');
      await pick(page, 'ver-status', /VERIFIED/i);
      await page.getByLabel('PRN issued').fill(`PRN${at.mis}`);
      await button(page, 'Record verification').click();
      await expect(row(page, at.student).first()).toContainText('ACTIVE');
    });
  }

  await test.step('every ITI sees only its own trainees', async () => {
    await expect(row(page, 'Neha Sharma')).toHaveCount(0);
    await choose('Govt ITI Pusa');
    await expect(row(page, 'Neha Sharma').first()).toBeVisible();
    await expect(row(page, 'Anjali Nair')).toHaveCount(0);
  });
});
