import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/crypto.js';
import { loadConfig } from '../src/config.js';

const base = process.env.TEST_DATABASE_URL ?? 'mysql://erp:erp@127.0.0.1:3306';

export async function testApp(): Promise<FastifyInstance> {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: `${base.replace(/\/$/, '')}/iti_erp_test`,
    LOGIN_MAX_FAILURES: '5',
  });
  return buildApp(config);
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

/** Masters a fresh database needs: a state, district, plan, category, trades. */
export async function seedMasters(app: FastifyInstance) {
  const db = app.db;
  const existing = await db.selectFrom('states').select('id').where('code', '=', 'BR').executeTakeFirst();
  if (existing) {
    const d = await db.selectFrom('districts').select('id').where('state_id', '=', existing.id).executeTakeFirstOrThrow();
    const t2 = await db.selectFrom('cts_trades').select('id').where('dgt_trade_code', '=', 'ELEC').executeTakeFirstOrThrow();
    const t6 = await db.selectFrom('cts_trades').select('id').where('dgt_trade_code', '=', 'SEW6').executeTakeFirstOrThrow();
    return { stateId: Number(existing.id), districtId: Number(d.id), trade2y: Number(t2.id), trade6m: Number(t6.id) };
  }
  const s = await db.insertInto('states').values({ code: 'BR', name: 'Bihar', gst_state_code: '10' }).executeTakeFirstOrThrow();
  const stateId = Number(s.insertId);
  const d = await db.insertInto('districts').values({ state_id: stateId, name: 'Patna' }).executeTakeFirstOrThrow();
  await db.insertInto('plans').values([
    { code: 'ONE', name: 'Single ITI', billing_cycle: 'YEARLY', price: '12000.00', max_institutes: 1, trial_days: 0 },
    { code: 'TRIAL', name: 'Trial', billing_cycle: 'MONTHLY', price: '0.00', max_institutes: 3, trial_days: 30 },
  ]).execute();
  await db.insertInto('reservation_categories').values({ state_id: stateId, code: 'EBC', name: 'Extremely Backward Class', sidh_category: 'OBC' }).execute();
  const t2 = await db.insertInto('cts_trades').values({ dgt_trade_code: 'ELEC', name: 'Electrician', trade_type: 'ENGINEERING', duration_months: 24, min_qualification: '10TH', seats_per_unit: 20 }).executeTakeFirstOrThrow();
  const t6 = await db.insertInto('cts_trades').values({ dgt_trade_code: 'SEW6', name: 'Sewing Technology', trade_type: 'NON_ENGINEERING', duration_months: 6, min_qualification: '8TH', seats_per_unit: 20 }).executeTakeFirstOrThrow();
  return { stateId, districtId: Number(d.insertId), trade2y: Number(t2.insertId), trade6m: Number(t6.insertId) };
}

export async function createPlatformAdmin(app: FastifyInstance, email: string, password: string) {
  await app.db.insertInto('users').values({ name: 'Platform Admin', email, user_type: 'PLATFORM', password_hash: await hashPassword(password) }).execute();
}
