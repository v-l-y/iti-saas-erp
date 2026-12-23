import { expect, test, type Page } from '@playwright/test';
import { button, open, pick, row, says, signIn } from './screen';

const save = (page: Page) => page.getByTestId('master-form').getByRole('button', { name: 'Save' }).click();
/** Fill the open form by the key of each field; an array chooses in a list. */
async function fill(page: Page, values: Record<string, string | [string]>) {
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value)) await pick(page, `mf-${key}`, value[0]);
    else await page.locator(`#mf-${key}`).fill(value);
  }
}

test('the platform administrator adds and corrects every master', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, 'platform@e2e.test', 'Platform-pass-2026');
  await open(page, 'Masters', 'Platform masters');

  await test.step('plan with a feature, then a new price', async () => {
    await page.getByTestId('add-plan').click();
    await fill(page, { code: 'E2E-MASTER', name: 'E2E Master plan', price: '5000', max_institutes: '2' });
    await page.getByTestId('add-plan-feature').click();
    await page.getByLabel('Feature code').fill('EXAM');
    await save(page);
    await says(page, /./);
    if (await page.getByTestId('load-managed-plans').isVisible()) await page.getByTestId('load-managed-plans').click();
    await row(page, 'E2E-MASTER').getByRole('button', { name: 'Edit' }).click();
    await fill(page, { price: '6000' });
    await save(page);
    await expect(row(page, 'E2E-MASTER')).toContainText('6000');
  });

  await test.step('trade and its subject', async () => {
    await page.getByTestId('tab-trades').click();
    await page.getByTestId('add-trade').click();
    await fill(page, { dgt_trade_code: 'E2E-MST', name: 'AAA Test trade', trade_type: ['NON_ENGINEERING'], duration_months: ['12 months'], min_qualification: ['8th pass'], tenth_subject_rule: ['Any subjects'], seats_per_unit: '20' });
    await save(page);
    const trade = row(page, 'E2E-MST');
    await trade.getByRole('button', { name: 'Edit' }).click();
    await fill(page, { seats_per_unit: '24' });
    await save(page);
    await expect(trade).toContainText('24');
    await trade.getByRole('button', { name: 'View subjects' }).click();
    await page.getByTestId('add-subject').click();
    await fill(page, { course_year: ['Year 1'], subject_code: 'TT', name: 'Test theory', assessment_type: ['Trade theory'], max_marks: '100', pass_marks: '40' });
    await save(page);
    const subject = page.getByTestId('master-subjects').getByRole('row').filter({ hasText: 'Test theory' });
    await subject.getByRole('button', { name: 'Edit' }).click();
    await fill(page, { pass_marks: '33' });
    await save(page);
    await expect(subject).toContainText('33 / 100');
  });

  await test.step('session, intake and the history of its dates', async () => {
    await page.getByTestId('tab-sessions').click();
    await page.getByTestId('add-session').click();
    await fill(page, { session_year: '2031', session_code: 'E2E31', label: '2031-32' });
    await save(page);
    await page.getByTestId('master-sessions').getByRole('row').filter({ hasText: 'E2E31' }).getByRole('button', { name: 'Edit' }).click();
    await fill(page, { label: '2031-33' });
    await save(page);
    await expect(page.getByTestId('master-sessions')).toContainText('2031-33');
    await page.getByTestId('add-intake').click();
    await fill(page, { academic_session_id: ['2031-33'], admission_end_date: '2031-08-31', training_start_date: '2031-09-01', training_period_end_date: '2032-08-31', source_order_reference: 'E2E order' });
    await save(page);
    const intake = page.getByTestId('master-intakes').getByRole('row').filter({ hasText: '2031-33' });
    await intake.getByRole('button', { name: 'Edit' }).click();
    await fill(page, { admission_end_date: '2031-08-30' });
    await save(page);
    await expect(page.getByTestId('master-form').getByTestId('form-error')).toBeVisible();
    await fill(page, { change_reason: 'New DGT order' });
    await save(page);
    await intake.getByRole('button', { name: 'Date history' }).click();
    await expect(page.getByTestId('intake-history')).toContainText('New DGT order');
  });

  await test.step('exam cycle', async () => {
    await page.getByTestId('tab-exam-cycles').click();
    await page.getByTestId('add-cycle').click();
    await fill(page, { code: 'E2E-MST-C', name: 'E2E cycle 2032', cycle_type: ['Mains'], eligibility_entry_start: '2032-06-01', eligibility_entry_end: '2032-06-20', source_order_reference: 'E2E order' });
    await save(page);
    await row(page, 'E2E-MST-C').getByRole('button', { name: 'Edit' }).click();
    await fill(page, { cbt_fee_per_trainee: '225' });
    await save(page);
    await expect(row(page, 'E2E-MST-C')).toContainText('225');
  });

  await test.step('normative fee and its confirmed year', async () => {
    await page.getByTestId('tab-normative-fees').click();
    await page.getByTestId('add-normative-cap').click();
    await fill(page, { state_id: ['Kerala'], trade_type: ['NON_ENGINEERING'], base_annual_fee: '15000', effective_from: '2031-04-01', source_order_reference: 'E2E fee order' });
    await save(page);
    const cap = page.getByTestId('master-normative-fees').getByRole('row').filter({ hasText: 'E2E fee order' });
    await cap.getByRole('button', { name: 'Edit' }).click();
    await fill(page, { base_annual_fee: '16000' });
    await save(page);
    await expect(cap).toContainText('16000');
    await pick(page, 'ny-cap', /Kerala/);
    await page.locator('#ny-year').fill('2032');
    await page.locator('#ny-amount').fill('16500');
    await page.locator('#ny-ref').fill('E2E confirmation');
    await button(page, 'Save yearly fee').click();
    await expect(cap).toContainText('Y2032: 16500');
  });

  await test.step('calendar of the year: added, changed, removed', async () => {
    await page.getByTestId('tab-calendar').click();
    await pick(page, 'ce-intake', /2031-33/);
    await page.locator('#ce-title').fill('State holiday');
    await page.locator('#ce-start').fill('2031-10-02');
    await page.locator('#ce-source').fill('E2E calendar');
    await button(page, 'Add').click();
    await row(page, 'State holiday').getByRole('button', { name: 'Edit' }).click();
    await page.locator('#ce-title').fill('Gandhi Jayanti');
    await button(page, 'Save').click();
    await row(page, 'Gandhi Jayanti').getByRole('button', { name: 'Remove' }).click();
    await expect(row(page, 'Gandhi Jayanti')).toHaveCount(0);
  });

  await test.step('a State: category, quota, trade rule and district', async () => {
    await page.getByTestId('tab-states').click();
    await button(page, 'Open Tripura').click();
    const inTable = (id: string, text: string) => page.getByTestId(id).getByRole('row').filter({ hasText: text });
    await button(page, 'Add seat category').click();
    await fill(page, { code: 'E2E-X', name: 'E2E class X', sidh_category: ['OBC'] });
    await save(page);
    await inTable('state-categories', 'E2E-X').getByRole('button', { name: 'Edit' }).click();
    await fill(page, { name: 'E2E class Y' });
    await save(page);
    await expect(inTable('state-categories', 'E2E-X')).toContainText('E2E class Y');
    await button(page, 'Add quota').click();
    await fill(page, { code: 'E2E-Q', name: 'E2E quota' });
    await save(page);
    await inTable('state-quotas', 'E2E-Q').getByRole('button', { name: 'Edit' }).click();
    await fill(page, { name: 'E2E quota two' });
    await save(page);
    await expect(inTable('state-quotas', 'E2E-Q')).toContainText('E2E quota two');
    await button(page, 'Add entry rule for a trade').click();
    await fill(page, { cts_trade_id: ['AAA Test trade'], min_age_years: '16', source_reference: 'E2E prospectus' });
    await save(page);
    await inTable('state-exceptions', 'AAA Test trade').getByRole('button', { name: 'Edit' }).click();
    await fill(page, { min_age_years: '17' });
    await save(page);
    await expect(inTable('state-exceptions', 'AAA Test trade')).toContainText('17');
    await inTable('state-exceptions', 'AAA Test trade').getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByTestId('state-exceptions')).toHaveCount(0);
    await button(page, 'Add district').click();
    await fill(page, { name: 'AAA E2E District' });
    await save(page);
    await inTable('state-districts', 'AAA E2E District').getByRole('button', { name: 'Edit' }).click();
    await fill(page, { name: 'AAB E2E District' });
    await save(page);
    await expect(inTable('state-districts', 'AAB E2E District')).toBeVisible();
  });
});
