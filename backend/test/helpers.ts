import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/crypto.js';
import { loadConfig, type Config } from '../src/config.js';

const base = process.env.TEST_DATABASE_URL ?? 'mysql://erp:erp@127.0.0.1:3306';
export const TEST_DB = process.env.TEST_DB_NAME ?? 'iti_erp_test';

export function testConfig(): Config {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: `${base.replace(/\/$/, '')}/${TEST_DB}`,
    LOGIN_MAX_FAILURES: '5',
    RATE_LIMIT_PER_MINUTE: '0',
    MFA_SECRET_KEY: 'test-secret-key-of-two-step-sign-in',
    OUTBOX_DRY_RUN: 'true',
    UPLOAD_DIR: join(tmpdir(), 'iti-erp-test-uploads'),
  });
}

export async function testApp(): Promise<FastifyInstance> {
  return buildApp(testConfig());
}

export async function login(app: FastifyInstance, loginId: string, password: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { login: loginId, password } });
  if (res.statusCode !== 200) throw new Error(`login failed for ${loginId}: ${res.body}`);
  return res.json().token as string;
}

export const auth = (token: string) => ({ authorization: `Bearer ${token}` });

let seq = 0;
/** Unique suffix so tests never collide on unique keys. */
export const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Test masters on top of the seeds: plans and two trades (seeds already provide Bihar and its districts). */
export async function seedMasters(app: FastifyInstance) {
  const db = app.db;
  const state = await db.selectFrom('states').select('id').where('code', '=', 'BR').executeTakeFirstOrThrow();
  const district = await db.selectFrom('districts').select('id').where('state_id', '=', state.id).where('name', '=', 'Patna').executeTakeFirstOrThrow();
  await db.insertInto('plans').ignore().values({ code: 'ONE', name: 'Single ITI', billing_cycle: 'YEARLY', price: '12000.00', max_institutes: 1, trial_days: 0 }).execute();
  await db.insertInto('cts_trades').ignore().values([
    { dgt_trade_code: 'ELEC', name: 'Electrician', trade_type: 'ENGINEERING', duration_months: 24, min_qualification: '10TH', seats_per_unit: 20 },
    { dgt_trade_code: 'SEW6', name: 'Sewing Technology', trade_type: 'NON_ENGINEERING', duration_months: 6, min_qualification: '8TH', seats_per_unit: 20 },
  ]).execute();
  const t2 = await db.selectFrom('cts_trades').select('id').where('dgt_trade_code', '=', 'ELEC').executeTakeFirstOrThrow();
  const t6 = await db.selectFrom('cts_trades').select('id').where('dgt_trade_code', '=', 'SEW6').executeTakeFirstOrThrow();
  return { stateId: Number(state.id), districtId: Number(district.id), trade2y: Number(t2.id), trade6m: Number(t6.id) };
}

export async function createPlatformAdmin(app: FastifyInstance, email: string, password: string) {
  await app.db.insertInto('users').values({ name: 'Platform Admin', email, user_type: 'PLATFORM', password_hash: await hashPassword(password) }).execute();
}

export const PASSWORD = 'Strong-pass-2026';

/**
 * A ready test world: app, masters, a platform admin, and helpers to onboard organizations and
 * invite staff. Each test file calls this once in beforeAll.
 */
export async function makeWorld() {
  const app = await testApp();
  const m = await seedMasters(app);
  const platformEmail = `platform-${uniq()}@example.in`;
  await createPlatformAdmin(app, platformEmail, PASSWORD);
  const platformToken = await login(app, platformEmail, PASSWORD);

  async function inject(method: string, url: string, token: string | null, payload?: unknown) {
    return app.inject({ method: method as 'GET', url, headers: token ? auth(token) : {}, ...(payload !== undefined ? { payload: payload as object } : {}) });
  }

  async function onboard(planCode = 'ONE') {
    const code = `soc-${uniq()}`;
    const adminEmail = `admin-${uniq()}@example.in`;
    const res = await inject('POST', '/platform/organizations', platformToken, {
      code, legal_name: `Society ${code}`, display_name: `Society ${code}`, org_type: 'SOCIETY', plan_code: planCode, admin: { email: adminEmail },
    });
    if (res.statusCode !== 201) throw new Error(res.body);
    const { organizationId, invitation } = res.json();
    const acc = await inject('POST', '/auth/invitations/accept', null, { token: invitation.token, name: 'Org Admin', password: PASSWORD });
    if (acc.statusCode !== 200) throw new Error(acc.body);
    return { orgId: organizationId as number, token: await login(app, adminEmail, PASSWORD), adminEmail };
  }

  const institutePayload = () => ({
    official_name: `Govt ITI ${uniq()}`, mis_code: `GR${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`,
    ownership: 'GOVT', address_line: 'Main Road', village_city: 'Patna', district_id: m.districtId, state_id: m.stateId, pin_code: '800001',
  });

  async function addInstitute(orgId: number, token: string) {
    const res = await inject('POST', `/orgs/${orgId}/institutes`, token, institutePayload());
    if (res.statusCode !== 201) throw new Error(res.body);
    return res.json().instituteId as number;
  }

  async function inviteAndAccept(orgId: number, adminToken: string, role: string, instituteId: number | null) {
    const email = `${role.toLowerCase().replace(/_/g, '-')}-${uniq()}@example.in`;
    const inv = await inject('POST', `/orgs/${orgId}/invitations`, adminToken, { email, role_code: role, institute_id: instituteId });
    if (inv.statusCode !== 201) throw new Error(inv.body);
    const acc = await inject('POST', '/auth/invitations/accept', null, { token: inv.json().token, name: role.slice(0, 40), password: PASSWORD });
    if (acc.statusCode !== 200) throw new Error(acc.body);
    return { token: await login(app, email, PASSWORD), email, userId: acc.json().userId as number };
  }

  return { app, m, platformToken, inject, onboard, institutePayload, addInstitute, inviteAndAccept };
}
