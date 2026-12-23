import { expect, test, type Page } from '@playwright/test';
import { makeSchool, staffPassword } from './school';

async function pick(page: Page, id: string, option: string | RegExp) {
  await page.locator(id).click();
  await page.getByRole('option', { name: option }).click();
}
const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 e2e') });

test('instructor with IPRN, DST MoU, renewal and records', async ({ page, request }) => {
  await makeSchool(request, 'comply', 'GR10002222', ['PRINCIPAL']);
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill('comply-principal@e2e.test');
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Compliance' }).click();
  await expect(page.getByText('The end date of the affiliation is not entered.')).toBeVisible();
  await expect(page.getByText(/no trade instructor mapped on NIMS/)).toBeVisible();
  const save = () => page.getByRole('button', { name: 'Save', exact: true }).click();

  await page.getByRole('tab', { name: 'Instructors' }).click();
  await page.getByRole('button', { name: 'Add staff member' }).click();
  await save();
  await expect(page.getByText('Fill in: Employee code')).toBeVisible();
  await page.getByLabel('Employee code').fill('INS-1');
  await page.getByLabel('Full name').fill('Sunita Devi');
  await page.getByLabel('Designation').fill('Instructor');
  await page.getByLabel('Mobile (10 digits)').fill('9310000501');
  await page.getByLabel('Joining date').fill('2025-04-01');
  await save();
  await expect(page.getByText('Staff member saved.')).toBeVisible();
  const row = page.getByRole('row', { name: /Sunita Devi/ });
  await page.getByRole('button', { name: 'NIMS Sunita Devi' }).click();
  await pick(page, '#mf-status', 'Approved');
  await save();
  await expect(page.getByText('Enter the IPRN that NIMS issued on approval')).toBeVisible();
  await page.getByLabel('IPRN').fill('IPRN-E2E-1');
  await save();
  await expect(page.getByText('NIMS status saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Assign unit Sunita Devi' }).click();
  await pick(page, '#mf-trade_unit_id', /Electrician/);
  await save();
  await row.getByRole('button', { name: 'Mapped' }).click();
  await expect(row).toContainText('Mapped on NIMS');

  await page.getByRole('tab', { name: 'DST' }).click();
  await page.getByRole('button', { name: 'Add MoU' }).click();
  await pick(page, '#mf-trade_unit_id', /Electrician/);
  await page.getByLabel('Company *', { exact: true }).fill('Bihar Motors');
  await page.getByLabel('Address of the company').fill('Industrial Area');
  await pick(page, '#mf-industry_state_id', 'Bihar');
  await page.getByLabel('Employees').fill('45');
  await page.getByLabel('Average yearly turnover (₹)').fill('12000000');
  await page.getByLabel('MoU from').fill('2026-01-01');
  await page.getByLabel('MoU until').fill('2028-12-31');
  await save();
  await expect(page.getByText('MoU saved as a draft.')).toBeVisible();
  await page.getByRole('button', { name: 'Submitted to DGT' }).click();
  await expect(page.getByText(/Upload the signed MoU and the OJT plan/)).toBeVisible();
  for (const [button, name] of [['Upload MoU', 'mou.pdf'], ['Upload OJT plan', 'plan.pdf']] as const) {
    await page.getByRole('button', { name: button }).click();
    await page.locator('#mf-file').setInputFiles(pdf(name));
    await save();
    await expect(page.getByText('File saved.')).toBeVisible();
  }
  await page.getByRole('button', { name: 'Submitted to DGT' }).click();
  await page.getByRole('button', { name: 'Approved by DGT' }).click();
  await page.getByLabel('Order number').fill('DGT/DST/2026/5');
  await save();
  await expect(page.getByText('MoU approved.')).toBeVisible();
  await page.screenshot({ path: 'test-results/compliance-dst.png', fullPage: true });

  await page.getByRole('tab', { name: 'Affiliation' }).click();
  await page.getByRole('button', { name: 'Add application or order' }).click();
  await save();
  await page.getByRole('button', { name: 'Update' }).click();
  await pick(page, '#mf-status', 'Approved');
  await page.getByLabel('Order number').fill('DGT/R/9');
  await page.getByLabel('Order date').fill('2026-04-01');
  await page.locator('#mf-file').setInputFiles(pdf('order.pdf'));
  await save();
  await expect(page.getByText('Affiliation from 2026-04-01 until 2032-03-31')).toBeVisible();

  await page.getByRole('tab', { name: 'Records' }).click();
  await page.getByRole('button', { name: 'Add record' }).click();
  await page.getByLabel('Title').fill('Water test');
  await page.getByLabel('Date *', { exact: true }).fill('2026-01-05');
  await save();
  await expect(page.getByRole('row', { name: /Water test/ })).toContainText('2026-04-05');
  await page.getByRole('tab', { name: /To do/ }).click();
  await expect(page.getByText('Water quality test: was due on 2026-04-05.')).toBeVisible();
  await expect(page.getByText(/no trade instructor mapped/)).toBeHidden();
  await page.screenshot({ path: 'test-results/compliance.png', fullPage: true });
});
