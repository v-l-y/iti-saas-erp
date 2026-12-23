import { expect, test, type Page } from '@playwright/test';
import { makeSchool } from './school';
import { button, open, pdf, pick, row, says, signIn } from './screen';

const save = (page: Page) => button(page, 'Save').click();
async function view(page: Page, click: () => Promise<void>) {
  const popup = page.waitForEvent('popup');
  await click();
  await (await popup).close();
}

test('compliance: staff who change and leave, MoUs, applications, grading and records', async ({ page, request }) => {
  await makeSchool(request, 'register', 'GR10002402', ['PRINCIPAL', 'CLERK']);
  await signIn(page, 'register-principal@e2e.test');
  await open(page, 'Compliance');

  await test.step('an instructor: added, corrected, sent back by NIMS, unit given and ended, left', async () => {
    await page.getByRole('tab', { name: 'Instructors' }).click();
    await button(page, 'Add staff member').click();
    await page.getByLabel('Employee code').fill('INS-7');
    await page.getByLabel('Full name').fill('Manoj Kumar');
    await page.getByLabel('Designation').fill('Instructor');
    await page.getByLabel('Mobile (10 digits)').fill('9310000707');
    await page.getByLabel('Joining date').fill('2025-04-01');
    await save(page);
    await says(page, 'Staff member saved.');
    await button(page, 'Change Manoj Kumar').click();
    await page.getByLabel('Designation').fill('Senior instructor');
    await save(page);
    await expect(row(page, 'Manoj Kumar')).toContainText('Senior instructor');
    await button(page, 'NIMS Manoj Kumar').click();
    await pick(page, 'mf-status', 'Sent back');
    await save(page);
    await expect(row(page, 'Manoj Kumar')).toContainText('Sent back');
    await button(page, 'Assign unit Manoj Kumar').click();
    await pick(page, 'mf-trade_unit_id', /Electrician/);
    await save(page);
    await says(page, 'Trade unit assigned.');
    await row(page, 'Manoj Kumar').getByRole('button', { name: 'End', exact: true }).click();
    await save(page);
    await says(page, 'Assignment ended.');
    await button(page, 'Has left Manoj Kumar').click();
    await save(page);
    await expect(row(page, 'Manoj Kumar')).toContainText('Left on');
  });

  await test.step('a MoU: changed, submitted, rejected, submitted again, approved, ended', async () => {
    await page.getByRole('tab', { name: 'DST' }).click();
    await button(page, 'Add MoU').click();
    await pick(page, 'mf-trade_unit_id', /Electrician/);
    await page.getByLabel('Company *', { exact: true }).fill('Patna Motors');
    await page.getByLabel('Address of the company').fill('Industrial Area');
    await pick(page, 'mf-industry_state_id', 'Bihar');
    await page.getByLabel('Employees').fill('45');
    await page.getByLabel('Average yearly turnover (₹)').fill('12000000');
    await page.getByLabel('MoU from').fill('2026-01-01');
    await page.getByLabel('MoU until').fill('2028-12-31');
    await save(page);
    const mou = row(page, /Patna|Magadh/);
    await mou.getByRole('button', { name: 'Change' }).click();
    await page.getByLabel('Company *', { exact: true }).fill('Magadh Motors');
    await save(page);
    await expect(mou).toContainText('Magadh Motors');
    for (const [label, name] of [['Upload MoU', 'mou.pdf'], ['Upload OJT plan', 'plan.pdf']] as const) {
      await button(page, label).click();
      await page.locator('#mf-file').setInputFiles(pdf(name));
      await save(page);
      await says(page, 'File saved.');
    }
    await view(page, () => button(page, 'View MoU').click());
    await view(page, () => button(page, 'View OJT plan').click());
    await button(page, 'Submitted to DGT').click();
    await button(page, 'Rejected by DGT').click();
    await page.getByLabel('Reason').fill('Turnover proof missing');
    await save(page);
    await expect(mou).toContainText('Rejected');
    // A rejected MoU goes back to draft once it is corrected.
    await mou.getByRole('button', { name: 'Change' }).click();
    await page.getByLabel('Average yearly turnover (₹)').fill('15000000');
    await save(page);
    await button(page, 'Submitted to DGT').click();
    await button(page, 'Approved by DGT').click();
    await page.getByLabel('Order number').fill('DGT/DST/77');
    await save(page);
    await says(page, 'MoU approved.');
    await mou.getByRole('button', { name: 'End', exact: true }).click();
    await page.getByLabel('Reason').fill('Company closed');
    await save(page);
    await expect(mou).toContainText('Terminated');
  });

  await test.step('an application with its order, and the grading', async () => {
    await page.getByRole('tab', { name: 'Affiliation' }).click();
    await button(page, 'Add application or order').click();
    await pick(page, 'mf-event_type', 'Change of name');
    await page.getByLabel('New name').fill('Govt ITI Patna City');
    await save(page);
    await button(page, 'Update').click();
    await pick(page, 'mf-status', 'Approved');
    await page.getByLabel('Order number').fill('DGT/N/4');
    await page.getByLabel('Order date').fill('2026-04-01');
    await page.locator('#mf-file').setInputFiles(pdf('order.pdf'));
    await save(page);
    await says(page, 'Status saved.');
    await view(page, () => button(page, 'View file').click());
    await button(page, 'Add grading').click();
    await pick(page, 'mf-academic_session_id', /./);
    await page.getByLabel('Grade (score)').fill('2.35');
    await page.getByLabel('Order or list it comes from').fill('DGT grading list');
    await save(page);
    await expect(page.getByText('2.35 · DGT grading list')).toBeVisible();
  });

  await test.step('a record with a scan: added, seen, removed', async () => {
    await page.getByRole('tab', { name: 'Records' }).click();
    await button(page, 'Add record').click();
    await pick(page, 'mf-record_type', 'Fire safety certificate');
    await page.getByLabel('Title').fill('Fire NOC');
    await page.locator('#mf-file').setInputFiles(pdf('noc.pdf'));
    await save(page);
    await view(page, () => row(page, 'Fire NOC').getByRole('button', { name: 'View file' }).click());
    await button(page, 'Remove Fire NOC').click();
    await page.getByLabel('Reason').fill('Entered twice');
    await save(page);
    await expect(row(page, 'Fire NOC')).toHaveCount(0);
  });

  await test.step('the clerk has no compliance page', async () => {
    const clerk = await (await page.context().browser()!.newContext()).newPage();
    await signIn(clerk, 'register-clerk@e2e.test');
    await expect(clerk.getByRole('navigation').getByRole('link', { name: 'Compliance' })).toHaveCount(0);
  });
});
