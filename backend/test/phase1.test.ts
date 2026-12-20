import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auth, createPlatformAdmin, login, seedMasters, testApp, uniq } from './helpers.js';

let app: FastifyInstance;
let m: Awaited<ReturnType<typeof seedMasters>>;
let platformToken: string;
const PASSWORD = 'Strong-pass-2026';

beforeAll(async () => {
  app = await testApp();
  m = await seedMasters(app);
  const email = `platform-${uniq()}@example.in`;
  await createPlatformAdmin(app, email, PASSWORD);
  platformToken = await login(app, email, PASSWORD);
});
afterAll(async () => app?.close());

/** Onboard an organization and accept its admin invitation; returns the admin's token. */
async function onboard(planCode = 'ONE') {
  const code = `soc-${uniq()}`;
  const adminEmail = `admin-${uniq()}@example.in`;
  const res = await app.inject({
    method: 'POST', url: '/platform/organizations', headers: auth(platformToken),
    payload: { code, legal_name: `Society ${code}`, display_name: `Society ${code}`, org_type: 'SOCIETY', plan_code: planCode, admin: { email: adminEmail } },
  });
  expect(res.statusCode, res.body).toBe(201);
  const { organizationId, invitation } = res.json();
  const acc = await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: invitation.token, name: 'Org Admin', password: PASSWORD } });
  expect(acc.statusCode, acc.body).toBe(200);
  return { orgId: organizationId as number, token: await login(app, adminEmail, PASSWORD) };
}

const institutePayload = () => ({
  official_name: `Govt ITI ${uniq()}`, mis_code: `GR${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`,
  ownership: 'GOVT', address_line: 'Main Road', village_city: 'Patna', district_id: m.districtId, state_id: m.stateId, pin_code: '800001',
});

async function inviteAndAccept(orgId: number, adminToken: string, role: string, instituteId: number | null) {
  const email = `${role.toLowerCase()}-${uniq()}@example.in`;
  const inv = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(adminToken), payload: { email, role_code: role, institute_id: instituteId } });
  expect(inv.statusCode, inv.body).toBe(201);
  const acc = await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: inv.json().token, name: role, password: PASSWORD } });
  expect(acc.statusCode, acc.body).toBe(200);
  return login(app, email, PASSWORD);
}

describe('health and auth', () => {
  it('reports health', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('refuses masters without a token', async () => {
    const res = await app.inject({ method: 'GET', url: '/masters/trades' });
    expect(res.statusCode).toBe(401);
  });

  it('rejects a wrong password and locks the login after 5 failures', async () => {
    const email = `lock-${uniq()}@example.in`;
    await createPlatformAdmin(app, email, PASSWORD);
    for (let i = 0; i < 5; i++) {
      const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { login: email, password: 'wrong-password-1' } });
      expect(r.statusCode).toBe(401);
    }
    const locked = await app.inject({ method: 'POST', url: '/auth/login', payload: { login: email, password: PASSWORD } });
    expect(locked.statusCode).toBe(429);
  });

  it('ends the session on logout', async () => {
    const email = `out-${uniq()}@example.in`;
    await createPlatformAdmin(app, email, PASSWORD);
    const token = await login(app, email, PASSWORD);
    expect((await app.inject({ method: 'POST', url: '/auth/logout', headers: auth(token) })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/auth/me', headers: auth(token) })).statusCode).toBe(401);
  });
});

describe('onboarding and invitations', () => {
  it('only platform admins can create organizations', async () => {
    const { token } = await onboard();
    const res = await app.inject({ method: 'POST', url: '/platform/organizations', headers: auth(token), payload: {} });
    expect(res.statusCode).toBe(403);
  });

  it('creates a trial subscription for a trial plan', async () => {
    const { orgId, token } = await onboard('TRIAL');
    const res = await app.inject({ method: 'GET', url: `/orgs/${orgId}`, headers: auth(token) });
    expect(res.json().organization.status).toBe('TRIAL');
    expect(res.json().subscription.status).toBe('TRIALING');
  });

  it('refuses a weak password and a reused invitation', async () => {
    const { orgId, token } = await onboard('TRIAL');
    const inst = await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: institutePayload() });
    const instId = inst.json().instituteId;
    const inv = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(token), payload: { email: `c-${uniq()}@example.in`, role_code: 'CLERK', institute_id: instId } });
    const weak = await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: inv.json().token, name: 'Clerk', password: 'short' } });
    expect(weak.statusCode).toBe(422);
    const ok = await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: inv.json().token, name: 'Clerk', password: PASSWORD } });
    expect(ok.statusCode).toBe(200);
    const again = await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: inv.json().token, name: 'Clerk', password: PASSWORD } });
    expect(again.statusCode).toBe(404);
  });

  it('requires the right scope for each role', async () => {
    const { orgId, token } = await onboard('TRIAL');
    const orgRoleWithInstitute = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(token), payload: { email: `x-${uniq()}@example.in`, role_code: 'ORG_ADMIN', institute_id: 1 } });
    expect(orgRoleWithInstitute.statusCode).toBe(422);
    const instRoleWithout = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(token), payload: { email: `y-${uniq()}@example.in`, role_code: 'PRINCIPAL' } });
    expect(instRoleWithout.statusCode).toBe(422);
  });
});

describe('institutes, roles and tenant isolation', () => {
  it('enforces the plan institute limit', async () => {
    const { orgId, token } = await onboard('ONE');
    const first = await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: institutePayload() });
    expect(first.statusCode, first.body).toBe(201);
    const second = await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: institutePayload() });
    expect(second.statusCode).toBe(403);
    expect(second.json().error.code).toBe('PLAN_LIMIT');
  });

  it('refuses a district from another state', async () => {
    const { orgId, token } = await onboard('TRIAL');
    const other = await app.db.selectFrom('states').select('id').where('code', '=', 'UP').executeTakeFirstOrThrow();
    const res = await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: { ...institutePayload(), state_id: Number(other.id) } });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.details.constraint).toBe('fk_inst_district');
  });

  it('keeps organizations apart', async () => {
    const a = await onboard('TRIAL');
    const b = await onboard('TRIAL');
    const inst = await app.inject({ method: 'POST', url: `/orgs/${a.orgId}/institutes`, headers: auth(a.token), payload: institutePayload() });
    const instId = inst.json().instituteId;
    expect((await app.inject({ method: 'GET', url: `/orgs/${a.orgId}`, headers: auth(b.token) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: `/orgs/${a.orgId}/institutes/${instId}`, headers: auth(b.token) })).statusCode).toBe(403);
    // Org B's admin addressing org A's institute through org B's URL: not found in B.
    expect((await app.inject({ method: 'GET', url: `/orgs/${b.orgId}/institutes/${instId}`, headers: auth(b.token) })).statusCode).toBe(404);
  });

  it('gives a principal institute powers only', async () => {
    const { orgId, token } = await onboard('TRIAL');
    const i1 = (await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: institutePayload() })).json().instituteId;
    const i2 = (await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: institutePayload() })).json().instituteId;
    const principal = await inviteAndAccept(orgId, token, 'PRINCIPAL', i1);

    const list = await app.inject({ method: 'GET', url: `/orgs/${orgId}/institutes`, headers: auth(principal) });
    expect(list.json().institutes.map((i: { id: number }) => i.id)).toEqual([i1]);
    expect((await app.inject({ method: 'GET', url: `/orgs/${orgId}/institutes/${i2}`, headers: auth(principal) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(principal), payload: institutePayload() })).statusCode).toBe(403);
    const orgInvite = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(principal), payload: { email: `z-${uniq()}@example.in`, role_code: 'ORG_ADMIN' } });
    expect(orgInvite.statusCode).toBe(403);
    const clerkInvite = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(principal), payload: { email: `cl-${uniq()}@example.in`, role_code: 'CLERK', institute_id: i1 } });
    expect(clerkInvite.statusCode).toBe(201);
  });

  it('removes access when a membership is revoked', async () => {
    const { orgId, token } = await onboard('TRIAL');
    const instId = (await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: institutePayload() })).json().instituteId;
    const clerk = await inviteAndAccept(orgId, token, 'CLERK', instId);
    const members = (await app.inject({ method: 'GET', url: `/orgs/${orgId}/members`, headers: auth(token) })).json().members;
    const clerkMembership = members.find((x: { role_code: string }) => x.role_code === 'CLERK');
    expect((await app.inject({ method: 'POST', url: `/orgs/${orgId}/members/${clerkMembership.id}/revoke`, headers: auth(token) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/orgs/${orgId}/institutes/${instId}`, headers: auth(clerk) })).statusCode).toBe(403);
  });
});

describe('institute setup: shifts and trade units', () => {
  it('applies SIDH and affiliation rules to trade units', async () => {
    const { orgId, token } = await onboard('TRIAL');
    const instId = (await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: institutePayload() })).json().instituteId;
    const principal = await inviteAndAccept(orgId, token, 'PRINCIPAL', instId);
    const base = `/orgs/${orgId}/institutes/${instId}`;

    const badShift = await app.inject({ method: 'POST', url: `${base}/shifts`, headers: auth(principal), payload: { code: 'S1', name: 'Shift 1', start_time: '13:00', end_time: '08:00' } });
    expect(badShift.statusCode).toBe(422);
    const shift = await app.inject({ method: 'POST', url: `${base}/shifts`, headers: auth(principal), payload: { code: 'S1', name: 'Shift 1', start_time: '08:00', end_time: '13:00' } });
    expect(shift.statusCode, shift.body).toBe(201);
    const shiftId = shift.json().shiftId;
    const unit = { cts_trade_id: m.trade2y, shift_id: shiftId, unit_no: 1, affiliation_body: 'NCVT', sanctioned_seats: 20 };

    const ok = await app.inject({ method: 'POST', url: `${base}/trade-units`, headers: auth(principal), payload: { ...unit, sidh_shift_no: 1 } });
    expect(ok.statusCode, ok.body).toBe(201);

    const thirdRegular = await app.inject({ method: 'POST', url: `${base}/trade-units`, headers: auth(principal), payload: { ...unit, sidh_shift_no: 3, unit_no: 2 } });
    expect(thirdRegular.statusCode).toBe(422);
    expect(thirdRegular.json().error.details.constraint).toBe('chk_tu_third_shift_dst');

    const thirdDst = await app.inject({ method: 'POST', url: `${base}/trade-units`, headers: auth(principal), payload: { ...unit, sidh_shift_no: 3, unit_no: 2, training_mode: 'DST' } });
    expect(thirdDst.statusCode, thirdDst.body).toBe(201);

    const sessionIIonTwoYear = await app.inject({ method: 'POST', url: `${base}/trade-units`, headers: auth(principal), payload: { ...unit, sidh_shift_no: 6, unit_no: 3 } });
    expect(sessionIIonTwoYear.json().error.code).toBe('SHIFT_NOT_ALLOWED');

    const duplicate = await app.inject({ method: 'POST', url: `${base}/trade-units`, headers: auth(principal), payload: { ...unit, sidh_shift_no: 1 } });
    expect(duplicate.statusCode).toBe(409);

    const units = await app.inject({ method: 'GET', url: `${base}/trade-units`, headers: auth(principal) });
    expect(units.json().tradeUnits).toHaveLength(2);

    const audit = await app.db.selectFrom('audit_logs').select('action').where('institute_id', '=', instId).execute();
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['INSTITUTE_CREATED', 'SHIFT_CREATED', 'TRADE_UNIT_CREATED']));
  });

  it('lets a clerk view setup but not change it', async () => {
    const { orgId, token } = await onboard('TRIAL');
    const instId = (await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: institutePayload() })).json().instituteId;
    const clerk = await inviteAndAccept(orgId, token, 'CLERK', instId);
    expect((await app.inject({ method: 'GET', url: `/orgs/${orgId}/institutes/${instId}/shifts`, headers: auth(clerk) })).statusCode).toBe(200);
    const res = await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes/${instId}/shifts`, headers: auth(clerk), payload: { code: 'S2', name: 'Shift 2', start_time: '13:00', end_time: '18:00' } });
    expect(res.statusCode).toBe(403);
  });
});

describe('masters', () => {
  it('returns verified normative fees and trades', async () => {
    const { token } = await onboard('TRIAL');
    const fees = await app.inject({ method: 'GET', url: '/masters/normative-fees', headers: auth(token) });
    const amounts = fees.json().normativeFees.map((f: { base_annual_fee: string }) => f.base_annual_fee).sort();
    expect(amounts).toEqual(['21200.00', '26000.00']);
    const trades = await app.inject({ method: 'GET', url: '/masters/trades', headers: auth(token) });
    expect(trades.json().trades.length).toBeGreaterThanOrEqual(2);
  });
});

describe('reference seeds', () => {
  it('loads states, Bihar districts and the 2026 reservation split', async () => {
    const states = await app.db.selectFrom('states').select(({ fn }) => fn.countAll<number>().as('n')).executeTakeFirstOrThrow();
    expect(Number(states.n)).toBe(36);
    const districts = await app.db
      .selectFrom('districts as d').innerJoin('states as s', 's.id', 'd.state_id')
      .select(({ fn }) => fn.countAll<number>().as('n')).where('s.code', '=', 'BR').executeTakeFirstOrThrow();
    expect(Number(districts.n)).toBe(38);
    const split = await app.db
      .selectFrom('state_reservation_rules').select(({ fn }) => fn.sum<string>('percentage').as('total'))
      .where('admission_year', '=', 2026).where('reservation_category_id', 'is not', null).executeTakeFirstOrThrow();
    expect(Number(split.total)).toBe(100);
  });
});
