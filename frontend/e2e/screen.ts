import { createHmac } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { staffPassword } from './school';

/** What a person does on any page: sign in, open a page from the menu, choose in a list, read the answer. */
export async function signIn(page: Page, email: string, password = staffPassword) {
  await page.goto('/login');
  await page.getByLabel('Email or mobile').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/login/);
}

export async function open(page: Page, menu: string, heading: string = menu) {
  await page.getByRole('navigation').getByRole('link', { name: menu, exact: true }).click();
  await expect(page.getByRole('heading', { name: heading, exact: true, level: 1 })).toBeVisible();
}

/** Choose in a drop-down list by the id of its field. */
export async function pick(page: Page, id: string, option: string | RegExp) {
  await page.locator(`#${id}`).click();
  await page.getByRole('option', { name: option }).first().click();
}

export const row = (page: Page, text: string | RegExp) => page.getByRole('row').filter({ hasText: text });

export async function says(page: Page, text: string | RegExp) {
  await expect(page.getByRole('status').filter({ hasText: text }).first()).toBeVisible();
}

export async function refuses(page: Page, code: string) {
  await expect(page.getByTestId('form-error').filter({ hasText: code }).first()).toBeVisible();
}

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

export const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 end-to-end test') });
export const png = (name: string) => ({
  name, mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
});

/** What an authenticator app does (RFC 6238). */
export function appCode(secret: string, stepsAhead = 0): string {
  const bits = [...secret.replaceAll(' ', '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + stepsAhead));
  const mac = createHmac('sha1', key).update(counter).digest();
  const at = mac[19]! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
