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
