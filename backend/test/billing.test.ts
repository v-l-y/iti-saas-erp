import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { indianDate } from '../src/dates.js';
import { splitGst } from '../src/services/billing.js';
import { runSubscriptionLifecycle } from '../src/workers/subscriptions.js';
import { code } from './class.js';
import { auth, makeWorld, testConfig, uniq } from './helpers.js';

const config = { ...testConfig(), PLATFORM_LEGAL_NAME: 'ERP Seller', PLATFORM_ADDRESS: 'Patna, Bihar', PLATFORM_GSTIN: '10ABCDE1234F1Z5', PLATFORM_SAC_CODE: '998315' };
let w: Awaited<ReturnType<typeof makeWorld>>;
let app: FastifyInstance;
beforeAll(async () => {
  w = await makeWorld();
  app = await buildApp(config);
});
afterAll(async () => { await app.close(); await w.app.close(); });

const day = (offset: number) => indianDate(new Date(Date.now() + offset * 86_400_000));
const call = (method: string, url: string, token: string, payload?: object) => app.inject({ method: method as 'GET', url, headers: auth(token), ...(payload ? { payload } : {}) });
const admin = (method: string, url: string, payload?: object) => call(method, url, w.platformToken, payload);
const subscription = (orgId: number) => w.app.db.selectFrom('subscriptions').selectAll().where('organization_id', '=', orgId).orderBy('id', 'desc').executeTakeFirstOrThrow();

describe('GST', () => {
  it('splits inside the state and uses IGST for another state', () => {
    expect(splitGst(1_200_000, 18, '10', '10')).toEqual({ cgst: 108_000, sgst: 108_000, igst: 0 });
    expect(splitGst(1_200_000, 18, '10', '09')).toEqual({ cgst: 0, sgst: 0, igst: 216_000 });
    expect(splitGst(9_999, 18, '10', '10')).toEqual({ cgst: 900, sgst: 900, igst: 0 });
  });
});

describe('subscription invoices', () => {
  it('goes from the invoice to a paid period', async () => {
    const o = await w.onboard('TRIAL');
    await w.app.db.updateTable('organizations').set({ contact_email: `billing-${uniq()}@example.in`, state_id: w.m.stateId }).where('id', '=', o.orgId).execute();
    expect((await call('POST', `/platform/organizations/${o.orgId}/invoices`, o.token, { plan_code: 'ONE' })).statusCode).toBe(403);
    expect(code(await admin('POST', `/platform/organizations/${o.orgId}/invoices`, {}))).toBe('PLAN_IS_FREE');
    const res = await admin('POST', `/platform/organizations/${o.orgId}/invoices`, { plan_code: 'ONE' });
    expect(res.statusCode, res.body).toBe(201);
    const inv = res.json();
    expect(inv).toMatchObject({ total: '14160.00', period_start: day(0), plan_code: 'ONE' });
    expect(inv.invoice_number).toMatch(/^INV\/\d\d-\d\d\/\d{5}$/);
    expect(inv.invoice_number.length).toBeLessThanOrEqual(16);
    expect(code(await admin('POST', `/platform/organizations/${o.orgId}/invoices`, { plan_code: 'ONE' }))).toBe('INVOICE_OPEN');
    expect(await w.app.db.selectFrom('notification_outbox').select('id').where('organization_id', '=', o.orgId).where('template_code', '=', 'SUBSCRIPTION_INVOICE').execute()).toHaveLength(1);

    const detail = (await call('GET', `/orgs/${o.orgId}/invoices/${inv.invoiceId}`, o.token)).json().invoice;
    expect(detail).toMatchObject({ subtotal: '12000.00', cgst: '1080.00', sgst: '1080.00', igst: '0.00', supplier_gstin: '10ABCDE1234F1Z5', supply_state_code: '10', status: 'ISSUED' });
    const other = await w.onboard('TRIAL');
    expect((await call('GET', `/orgs/${other.orgId}/invoices/${inv.invoiceId}`, other.token)).statusCode).toBe(404);

    const pay = (amount: number) => admin('POST', `/platform/invoices/${inv.invoiceId}/payments`, { amount, method: 'UPI', reference_number: 'UPI-1' });
    expect((await pay(4160)).json()).toMatchObject({ status: 'ISSUED', open: '10000.00' });
    expect((await subscription(o.orgId)).status).toBe('TRIALING');
    expect((await pay(10000.01)).json().error).toMatchObject({ code: 'PAYMENT_ABOVE_INVOICE', details: { open: '10000.00' } });
    expect(code(await admin('POST', `/platform/invoices/${inv.invoiceId}/void`, { reason: 'Wrong plan' }))).toBe('INVOICE_HAS_PAYMENTS');
    const last = (await pay(10000)).json();
    expect(last).toMatchObject({ status: 'PAID', open: '0.00', current_period_end: inv.period_end });
    expect(await subscription(o.orgId)).toMatchObject({ status: 'ACTIVE', current_period_end: inv.period_end, max_institutes: 1, price: '12000.00' });
    expect((await call('GET', `/orgs/${o.orgId}`, o.token)).json().organization.status).toBe('ACTIVE');

    // A bounced payment opens the invoice again; paying it again does not give a second year.
    expect((await admin('POST', `/platform/invoices/${inv.invoiceId}/payments/${last.paymentId}/cancel`, { reason: 'Bounced' })).statusCode).toBe(200);
    expect((await admin('GET', `/platform/invoices?status=ISSUED&organization_id=${o.orgId}`)).json().invoices[0]).toMatchObject({ paid: '4160.00', total: '14160.00' });
    expect((await pay(10000)).json().current_period_end).toBe(inv.period_end);
  });

  it('charges IGST for another state, no GST without a GSTIN, and needs the seller', async () => {
    const o = await w.onboard('ONE');
    await w.app.db.updateTable('organizations').set({ gstin: '09ABCDE1234F1Z5' }).where('id', '=', o.orgId).execute();
    expect(code(await w.inject('POST', `/platform/organizations/${o.orgId}/invoices`, w.platformToken, {}))).toBe('SELLER_NOT_CONFIGURED');
    const inv = (await admin('POST', `/platform/organizations/${o.orgId}/invoices`, {})).json();
    expect((await admin('GET', `/platform/invoices/${inv.invoiceId}`)).json().invoice).toMatchObject({ igst: '2160.00', cgst: '0.00', supply_state_code: '09' });
    expect((await admin('POST', `/platform/invoices/${inv.invoiceId}/void`, { reason: 'Wrong state' })).statusCode).toBe(200);
    const plain = await buildApp({ ...config, PLATFORM_GSTIN: undefined });
    const second = await plain.inject({ method: 'POST', url: `/platform/organizations/${o.orgId}/invoices`, headers: auth(w.platformToken), payload: {} });
    await plain.close();
    expect(second.json().total).toBe('12000.00');
    expect(Number(second.json().invoice_number.slice(-5))).toBe(Number(inv.invoice_number.slice(-5)) + 1);
  });

  it('lets the worker issue one renewal invoice and one usage figure a day', async () => {
    const o = await w.onboard('ONE');
    await w.app.db.updateTable('subscriptions').set({ current_period_end: day(3) }).where('organization_id', '=', o.orgId).execute();
    const own = () => w.app.db.selectFrom('subscription_invoices').select(['id', 'period_start']).where('organization_id', '=', o.orgId).execute();
    await runSubscriptionLifecycle(w.app.db, config);
    expect(await own()).toHaveLength(0);
    for (let i = 0; i < 2; i++) await runSubscriptionLifecycle(w.app.db, { ...config, BILLING_AUTO_INVOICE: 'true' });
    expect(await own()).toMatchObject([{ period_start: day(4) }]);
    const usage = (await call('GET', `/orgs/${o.orgId}/usage`, o.token)).json();
    expect(usage).toMatchObject({ usage: { institutes: 0, active_students: 0, users: 1 }, limits: { institutes: 1, users: null }, history: [{ snapshot_date: day(0), users: 1 }] });
  });
});

describe('plan limits and the status of a customer', () => {
  it('counts staff logins and open invitations, but not a second role', async () => {
    const o = await w.onboard('TRIAL');
    await w.app.db.updateTable('subscriptions').set({ max_users: 2 }).where('organization_id', '=', o.orgId).execute();
    const invite = (email: string) => call('POST', `/orgs/${o.orgId}/invitations`, o.token, { email, role_code: 'ORG_VIEWER' });
    const first = `viewer-${uniq()}@example.in`;
    expect((await invite(first)).statusCode).toBe(201);
    expect((await invite(first)).statusCode).toBe(201);
    expect(code(await invite(`third-${uniq()}@example.in`))).toBe('PLAN_LIMIT');
    expect((await invite(o.adminEmail)).statusCode).toBe(201);
  });

  it('keeps a module outside the plan readable', async () => {
    const planCode = `NOEXAM${uniq().toUpperCase()}`;
    expect((await admin('POST', '/platform/plans', { code: planCode, name: 'Without exams', billing_cycle: 'YEARLY', price: 1, features: [{ feature_code: 'COMPLIANCE', is_enabled: false }] })).statusCode).toBe(201);
    const o = await w.onboard(planCode);
    const base = `/orgs/${o.orgId}/institutes/${await w.addInstitute(o.orgId, o.token)}/compliance`;
    expect((await call('GET', `${base}/staff`, o.token)).statusCode).toBe(200);
    expect(code(await call('POST', `${base}/staff`, o.token, {}))).toBe('FEATURE_NOT_IN_PLAN');
  });

  it('suspends, reactivates and closes an organization', async () => {
    const o = await w.onboard('TRIAL');
    const set = (body: object) => admin('POST', `/platform/organizations/${o.orgId}/status`, body);
    const status = async () => (await call('GET', `/orgs/${o.orgId}`, o.token)).json().organization.status;
    expect(code(await set({ status: 'SUSPENDED' }))).toBe('REASON_REQUIRED');
    await set({ status: 'SUSPENDED', reason: 'Unpaid invoice' });
    expect(code(await call('PATCH', `/orgs/${o.orgId}`, o.token, { display_name: 'New name' }))).toBe('ORGANIZATION_READ_ONLY');
    await set({ status: 'ACTIVE' });
    expect(await status()).toBe('TRIAL');
    await set({ status: 'CANCELLED', reason: 'Left the service' });
    expect(await status()).toBe('CANCELLED');
    expect(await subscription(o.orgId)).toMatchObject({ status: 'CANCELLED', cancel_reason: 'Left the service' });
  });
});
