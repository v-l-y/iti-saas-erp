import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { indianDate } from '../src/dates.js';
import { makeWorld, PASSWORD, uniq } from './helpers.js';

type World = Awaited<ReturnType<typeof makeWorld>>;
let w: World;
let app: FastifyInstance;

beforeAll(async () => {
  w = await makeWorld();
  app = w.app;
});
afterAll(async () => { await app?.close(); });

const day = (offset: number) => indianDate(new Date(Date.now() + offset * 86_400_000));

describe('subscription renewal', () => {
  const subscription = (orgId: number) => app.db.selectFrom('subscriptions').selectAll().where('organization_id', '=', orgId).orderBy('id', 'desc').executeTakeFirstOrThrow();
  const renew = (orgId: number, body: object, token = w.platformToken) => w.inject('POST', `/platform/organizations/${orgId}/subscription/renew`, token, body);
  const canWrite = async (o: { orgId: number; token: string }) => (await w.inject('PATCH', `/orgs/${o.orgId}`, o.token, { display_name: `Society ${uniq()}` })).statusCode === 200;

  it('starts a paid period after an expired trial, and lets the customer work again', async () => {
    const o = await w.onboard('TRIAL');
    await app.db.updateTable('subscriptions').set({ status: 'EXPIRED', trial_ends_at: new Date(Date.now() - 86_400_000), current_period_start: day(-31), current_period_end: day(-1) }).where('organization_id', '=', o.orgId).execute();
    expect(await canWrite(o)).toBe(false);
    const body = { plan_code: 'ONE', expected_period_end: day(-1), payment_reference: 'NEFT 123' };
    expect((await renew(o.orgId, body, o.token)).statusCode).toBe(403);
    const res = await renew(o.orgId, body);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().subscription).toMatchObject({ plan_code: 'ONE', status: 'ACTIVE', current_period_start: day(0) });
    expect(await canWrite(o)).toBe(true);
    const org = (await w.inject('GET', `/orgs/${o.orgId}`, o.token)).json();
    expect([org.organization.status, org.subscription.max_institutes]).toEqual(['ACTIVE', 1]);
  });

  it('continues a paid period from its last day, and only once per click', async () => {
    const o = await w.onboard('ONE');
    await app.db.updateTable('subscriptions').set({ status: 'PAST_DUE', current_period_start: '2025-12-20', current_period_end: '2026-12-19' }).where('organization_id', '=', o.orgId).execute();
    const results = await Promise.all([1, 2].map(() => renew(o.orgId, { expected_period_end: '2026-12-19' })));
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await subscription(o.orgId)).toMatchObject({ status: 'ACTIVE', current_period_end: '2027-12-19' });
  });

  it('refuses an unknown plan and leaves a suspension in place', async () => {
    const o = await w.onboard('ONE');
    const end = (await subscription(o.orgId)).current_period_end;
    expect((await renew(o.orgId, { plan_code: 'NOPE', expected_period_end: end })).json().error.code).toBe('UNKNOWN_PLAN');
    await app.db.updateTable('organizations').set({ status: 'SUSPENDED', suspended_reason: 'Unpaid' }).where('id', '=', o.orgId).execute();
    expect((await renew(o.orgId, { expected_period_end: end })).statusCode).toBe(200);
    expect(await canWrite(o)).toBe(false);
  });
});

describe('forgotten password', () => {
  const forgot = (login: string) => w.inject('POST', '/auth/password/forgot', null, { login });
  const reset = (token: string, password: string) => w.inject('POST', '/auth/password/reset', null, { token, password });
  const signIn = async (login: string, password: string) => (await w.inject('POST', '/auth/login', null, { login, password })).statusCode;
  const messages = async (recipient: string) =>
    (await app.db.selectFrom('notification_outbox').select('payload').where('recipient', '=', recipient).where('template_code', '=', 'PASSWORD_RESET').orderBy('id').execute()).map((m) => (typeof m.payload === 'string' ? JSON.parse(m.payload) : m.payload).token as string);

  it('sets a new password once, and signs the account out everywhere', async () => {
    const o = await w.onboard('TRIAL');
    for (let i = 0; i < 5; i++) await signIn(o.adminEmail, 'wrong-pass-1');
    expect(await signIn(o.adminEmail, PASSWORD)).toBe(429);

    expect((await forgot(o.adminEmail.toUpperCase())).statusCode).toBe(202);
    const [token] = await messages(o.adminEmail);
    expect((await reset(token!, 'short')).json().error.code).toBe('WEAK_PASSWORD');
    const results = await Promise.all([1, 2].map(() => reset(token!, 'Changed-pass-2027')));
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 410]);
    expect((await w.inject('GET', '/auth/me', o.token)).statusCode).toBe(401);
    expect(await signIn(o.adminEmail, 'Changed-pass-2027')).toBe(200);
    expect(await signIn(o.adminEmail, PASSWORD)).toBe(401);
  });

  it('gives a stranger the same answer, returns no token and limits the messages', async () => {
    const o = await w.onboard('TRIAL');
    const unknown = await forgot(`nobody-${uniq()}@example.in`);
    const known = await forgot(o.adminEmail);
    expect([unknown.statusCode, unknown.body]).toEqual([known.statusCode, known.body]);
    for (let i = 0; i < 4; i++) await forgot(o.adminEmail);
    expect(await messages(o.adminEmail)).toHaveLength(3);
  });

  it('refuses an expired link', async () => {
    const o = await w.onboard('TRIAL');
    await forgot(o.adminEmail);
    await app.db.updateTable('password_reset_tokens').set({ expires_at: new Date(Date.now() - 1000) }).execute();
    const [token] = await messages(o.adminEmail);
    expect((await reset(token!, 'Changed-pass-2027')).json().error.code).toBe('RESET_LINK_INVALID');
  });
});
