import { expect, test, type Page } from '@playwright/test';
import { makeSchool, staffPassword } from './school';

async function open(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(email);
  await page.getByLabel('Password').fill(staffPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Attendance' }).click();
  await expect(page.getByText('Training period: 2025-09-01 – 2026-08-31')).toBeVisible();
}

test('the instructor marks attendance and the principal approves makeup', async ({ page, request, browser }) => {
  const { call, platform, enroll } = await makeSchool(request, 'attendance', 'GR10008888', ['PRINCIPAL', 'INSTRUCTOR']);
  await call('POST', '/platform/exam-cycles', platform, {
    code: 'E2E-ATT-MAINS', name: 'E2E Mains 2026', cycle_type: 'MAINS', eligibility_entry_start: '2026-06-01', eligibility_entry_end: '2026-06-30',
    min_attendance_pct: 80, min_makeup_attendance_pct: 50, source_order_reference: 'E2E order',
  });
  await enroll('Asha Kumari', '9200000001');
  await enroll('Ravi Ranjan', '9200000002');

  // Four working days: 6 to 9 October 2025.
  await open(page, 'attendance-instructor@e2e.test');
  await page.getByRole('tab', { name: 'Working days' }).click();
  await page.getByLabel('From date').fill('2025-10-06');
  await page.getByLabel('To date').fill('2025-10-09');
  await page.getByRole('button', { name: 'Fill calendar' }).click();
  await expect(page.getByText('4 days added to the calendar.')).toBeVisible();
  await expect(page.getByText('2025-10-09')).toBeVisible();
  await page.screenshot({ path: 'test-results/attendance-calendar.png', fullPage: true });

  await page.getByRole('tab', { name: 'Daily attendance' }).click();
  for (const [date, ravi] of [['2025-10-06', 'Present'], ['2025-10-07', 'Present'], ['2025-10-08', 'Half day'], ['2025-10-09', 'Absent']] as const) {
    await page.getByLabel('Date', { exact: true }).fill(date);
    await expect(page.getByText('Marked 0 of 2')).toBeVisible();
    await page.getByRole('row', { name: /Ravi Ranjan/ }).getByRole('button', { name: ravi, exact: true }).click();
    await page.getByRole('button', { name: 'Mark the rest present' }).click();
    await page.getByRole('button', { name: 'Save attendance' }).click();
    await expect(page.getByText('Attendance saved.')).toBeVisible();
  }
  await page.screenshot({ path: 'test-results/attendance-daily.png', fullPage: true });

  // 2.5 of 4 days is 62.5%: short, but inside the makeup range of the exam cycle.
  const principal = await (await browser.newContext()).newPage();
  await open(principal, 'attendance-principal@e2e.test');
  await principal.getByRole('tab', { name: 'Percentage and makeup' }).click();
  await expect(principal.getByRole('row', { name: /Ravi Ranjan/ })).toContainText('62.5%');
  await expect(principal.getByRole('row', { name: /Asha Kumari/ })).toContainText('Enough');
  await principal.locator('#sum-cycle').click();
  await principal.getByRole('option', { name: 'E2E Mains 2026' }).click();
  await principal.getByRole('button', { name: 'Plan makeup' }).click();
  await expect(principal.getByLabel('Makeup days *')).toHaveValue('1');
  await principal.getByLabel('From date *').fill('2025-11-03');
  await principal.getByLabel('To date *').fill('2025-11-03');
  await principal.getByRole('button', { name: 'Approve makeup' }).click();
  await expect(principal.getByText('Makeup approved.')).toBeVisible();
  await principal.getByRole('button', { name: 'Classes done' }).click();
  await expect(principal.getByRole('row', { name: /Ravi Ranjan.*Enough with makeup/ })).toBeVisible();
  await principal.screenshot({ path: 'test-results/attendance-makeup.png', fullPage: true });
});
