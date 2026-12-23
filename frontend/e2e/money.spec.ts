import { expect, test, type Page } from '@playwright/test';
import { makeSchool } from './school';
import { button, open, pick, refuses, row, says, signIn } from './screen';

test('fees: the administrator makes heads, the accountant the structure, the principal decides', async ({ page, request, browser }) => {
  test.setTimeout(150_000);
  const school = await makeSchool(request, 'money', 'GR10002301', ['ACCOUNTANT', 'PRINCIPAL']);
  // Joined before the ITI had a fee structure, so without a fee account.
  await school.enroll('Early Kumari', '9400000001');
  const admin = page;
  await signIn(admin, 'money-admin@e2e.test');
  const accountant: Page = await (await browser.newContext()).newPage();
  await signIn(accountant, 'money-accountant@e2e.test');
  const principal: Page = await (await browser.newContext()).newPage();
  await signIn(principal, 'money-principal@e2e.test');

  await test.step('fee heads of the society', async () => {
    await open(admin, 'Fee setup');
    const heads = admin.getByTestId('fee-head-form');
    for (const [code, name] of [['TUITION', 'Tuition fee'], ['LIBRARY', 'Library'], ['CAUTION', 'Caution money'], ['OLD', 'Old head']]) {
      await heads.getByLabel('Code *').fill(code!);
      await heads.getByLabel('Name *').fill(name!);
      if (code === 'CAUTION') await heads.getByLabel('Refundable').click();
      await heads.getByRole('button', { name: 'Add fee head' }).click();
      await expect(row(admin, code!).first()).toBeVisible();
    }
    await row(admin, 'LIBRARY').getByRole('button', { name: 'Edit' }).click();
    await heads.getByLabel('Name *').fill('Library fee');
    await heads.getByRole('button', { name: 'Save fee head' }).click();
    await expect(row(admin, 'LIBRARY').first()).toContainText('Library fee');
    await row(admin, 'OLD').getByRole('button', { name: 'Deactivate' }).click();
    await expect(row(admin, 'OLD').first()).toContainText('INACTIVE');

    // The accountant sees the heads but cannot change what belongs to the whole society.
    await open(accountant, 'Fee setup');
    await expect(row(accountant, 'LIBRARY').first()).toBeVisible();
    await expect(accountant.getByTestId('fee-head-form')).toHaveCount(0);
    await expect(accountant.getByTestId('edit-head')).toHaveCount(0);
  });

  await test.step('the accountant makes, corrects and starts the structure of the ITI', async () => {
    await button(accountant, 'Add fee structure').click();
    await pick(accountant, 'fs-trade', /Electrician/);
    await accountant.getByLabel('Structure code').fill('ELEC-25');
    await accountant.getByLabel('Structure name').fill('Electrician 2025');
    await accountant.getByLabel('Effective from').fill('2025-04-01');
    await pick(accountant, 'fs-item-head-0', /Tuition/);
    await accountant.locator('#fs-item-amount-0').fill('5000');
    await button(accountant, 'Add item').click();
    await pick(accountant, 'fs-item-head-1', /Caution/);
    await accountant.locator('#fs-item-amount-1').fill('900');
    await button(accountant, 'Add item').click();
    await button(accountant, 'Remove').last().click();
    await button(accountant, 'Save fee structure').click();
    const draft = row(accountant, 'ELEC-25');
    await expect(draft.first()).toContainText('DRAFT');
    await draft.getByRole('button', { name: 'Edit' }).click();
    await expect(accountant.locator('#fs-item-amount-1')).toHaveValue(/^900/);
    await accountant.locator('#fs-item-amount-1').fill('1000');
    await button(accountant, 'Save fee structure').click();
    await draft.getByRole('button', { name: 'Activate' }).click();
    await expect(draft.first()).toContainText('ACTIVE');
    await draft.getByRole('button', { name: 'Copy' }).click();
    await expect(row(accountant, 'DRAFT').first()).toBeVisible();
  });

  await school.enroll('Asha Kumari', '9400000002');

  await test.step('accounts: open a missing one, add a charge, set the due date', async () => {
    await open(accountant, 'Fee accounts');
    await button(accountant, 'Open fee account').click();
    await pick(accountant, 'fa-enrollment', /Early Kumari/);
    await accountant.locator('form').getByRole('button', { name: 'Open fee account' }).click();
    await expect(row(accountant, 'Early Kumari').first()).toContainText('6000');
    await row(accountant, 'Asha Kumari').first().click();
    await pick(accountant, 'fc-head', /Library/);
    await accountant.locator('#fc-amount').fill('200');
    await accountant.locator('#fc-desc').fill('Lost library card');
    await button(accountant, 'Add charge').click();
    await expect(accountant.getByRole('cell', { name: 'Lost library card' }).first()).toBeVisible();
    await expect(row(accountant, 'Asha Kumari').first()).toContainText('6200');
    await accountant.locator('#fd-date').fill('2025-10-10');
    await accountant.locator('#fd-reason').fill('First instalment');
    await button(accountant, 'Update due date').click();
    await says(accountant, /due date/i);
  });

  await test.step('the counter: drawer, cash, a movement, UPI', async () => {
    await open(accountant, 'Fee collection');
    await accountant.getByLabel('Opening balance').fill('100');
    await button(accountant, 'Open cash drawer').click();
    const pay = async (amount: string, method: string, reference?: string) => {
      await button(accountant, 'Collect payment').click();
      await pick(accountant, 'pay-account', /Asha Kumari/);
      await accountant.locator('#pay-amount').fill(amount);
      await pick(accountant, 'pay-method', method);
      if (reference) await accountant.locator('#pay-ref').fill(reference);
      await button(accountant, 'Save payment').click();
    };
    await pay('99999', 'CASH');
    await expect(accountant.getByTestId('form-error')).toContainText('more than the dues');
    await button(accountant, 'Close form').click();
    await pay('4000', 'CASH');
    await says(accountant, /RCP|PAY|receipt|Payment/i);
    await pay('1000', 'UPI', 'UPI-MONEY-1');
    await expect(row(accountant, 'UPI-MONEY-1').first()).toBeVisible();
    await pick(accountant, 'mv-type', /bank/i);
    await accountant.locator('#mv-amount').fill('3000');
    await accountant.locator('#mv-reason').fill('Deposited in the bank');
    await button(accountant, 'Add movement').click();
    await expect(accountant.getByText('Deposited in the bank').first()).toBeVisible();
    await row(accountant, 'UPI-MONEY-1').first().click();
    await expect(accountant.getByRole('heading', { name: 'Allocations' })).toBeVisible();
  });

  // The accountant asks, the principal says yes or no, or the accountant takes the request back.
  const ask = async (tab: string, form: string, fill: () => Promise<void>) => {
    await accountant.getByRole('tab', { name: tab }).click();
    await button(accountant, form).click();
    await fill();
    await button(accountant, 'Submit request').click();
    await expect(row(accountant, 'PENDING').first()).toBeVisible();
    await expect(row(accountant, 'PENDING').getByRole('button', { name: 'Approve' })).toHaveCount(0);
  };
  const decide = async (tab: string, decisionId: string, how: 'Approve' | 'Reject') => {
    await principal.reload();
    await principal.getByRole('tab', { name: tab }).click();
    if (how === 'Reject') {
      await row(principal, 'PENDING').first().getByRole('button', { name: 'Reject' }).click();
      await expect(principal.getByTestId('form-error').first()).toBeVisible();
      await principal.locator(`#${decisionId}`).fill('Not enough papers');
    }
    await row(principal, 'PENDING').first().getByRole('button', { name: how }).click();
    await expect(row(principal, 'PENDING')).toHaveCount(0);
  };
  const takeBack = async () => {
    await row(accountant, 'PENDING').first().getByRole('button', { name: 'Cancel' }).click();
    await expect(row(accountant, 'PENDING')).toHaveCount(0);
  };
  await open(accountant, 'Fee approvals');
  await open(principal, 'Fee approvals');

  await test.step('waiver: rejected, taken back', async () => {
    const waiver = () => ask('Waivers', 'Request waiver', async () => {
      await pick(accountant, 'wv-account', /Asha Kumari/);
      await accountant.locator('#wv-amount').fill('500');
      await accountant.locator('#wv-reason').fill('Income certificate shown');
    });
    await waiver();
    await decide('Waivers', 'wv-decision', 'Reject');
    await accountant.reload();
    await waiver();
    await takeBack();
  });

  await test.step('adjustment: rejected, then approved', async () => {
    const adjustment = () => ask('Adjustments', 'Request adjustment', async () => {
      await pick(accountant, 'adj-account', /Asha Kumari/);
      await pick(accountant, 'adj-charge', /Lost library card|Library/);
      await pick(accountant, 'adj-type', /credit/i);
      await accountant.locator('#adj-amount').fill('100');
      await accountant.locator('#adj-reason').fill('Card found');
    });
    await adjustment();
    await decide('Adjustments', 'adj-decision', 'Reject');
    await accountant.reload();
    await adjustment();
    await decide('Adjustments', 'adj-decision', 'Approve');
  });

  await test.step('reversal: rejected, taken back', async () => {
    const reversal = () => ask('Payment reversals', 'Request reversal', async () => {
      await pick(accountant, 'rv-payment', /1000/);
      await accountant.locator('#rv-reason').fill('Paid twice');
    });
    await accountant.reload();
    await reversal();
    await decide('Payment reversals', 'rv-decision', 'Reject');
    await accountant.reload();
    await reversal();
    await takeBack();
  });

  await test.step('refund of an overpaid account: rejected, taken back, approved, paid', async () => {
    // 500 more than the dues: the counter has to say that the rest is an advance.
    await open(accountant, 'Fee collection');
    await button(accountant, 'Collect payment').click();
    await pick(accountant, 'pay-account', /Asha Kumari/);
    await accountant.locator('#pay-amount').fill('1600');
    await pick(accountant, 'pay-method', 'UPI');
    await accountant.locator('#pay-ref').fill('UPI-MONEY-2');
    await accountant.getByLabel('₹500.00 is more than the dues').click();
    await button(accountant, 'Save payment').click();
    await expect(row(accountant, 'UPI-MONEY-2').first()).toBeVisible();
    await open(accountant, 'Fee approvals');
    const refund = () => ask('Refunds', 'Request refund', async () => {
      await accountant.locator('#rf-account').click();
      await accountant.getByRole('option', { name: /Asha Kumari/ }).click();
      await accountant.locator('#rf-amount').fill('500');
      await pick(accountant, 'rf-method', 'UPI');
      await accountant.locator('#rf-reason').fill('Paid too much');
    });
    await refund();
    await decide('Refunds', 'rf-decision', 'Reject');
    await accountant.reload();
    await refund();
    await takeBack();
    await refund();
    await decide('Refunds', 'rf-decision', 'Approve');
    await accountant.reload();
    await accountant.getByRole('tab', { name: 'Refunds' }).click();
    await button(accountant, 'Mark paid').click();
    await refuses(accountant, 'REFUND_REFERENCE_REQUIRED');
    await accountant.getByLabel('Payment reference').fill('UPI-BACK-1');
    await button(accountant, 'Mark paid').click();
    await expect(row(accountant, 'PAID').first()).toBeVisible();
  });

  await test.step('every report of the accountant opens and can be saved', async () => {
    await open(accountant, 'Fee reports');
    for (const [tab, text] of [['Day book', 'UPI-MONEY-2'], ['Head-wise collection', 'Tuition'], ['Outstanding', 'Early Kumari'], ['Defaulters', /./], ['Drawer reconciliation', /OPEN|3000|1100/], ['Waiver / refund register', 'Asha Kumari']] as const) {
      await accountant.getByRole('tab', { name: tab }).click();
      await button(accountant, 'Run report').click();
      await expect(accountant.getByRole('tabpanel').getByText(text).first()).toBeVisible();
      await expect(accountant.getByRole('alert')).toHaveCount(0);
    }
    const file = accountant.waitForEvent('download');
    await button(accountant, 'Download CSV').click();
    expect((await file).suggestedFilename()).toMatch(/\.csv$/);
  });
});
