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
    // Another address is not locked out by someone else's failures
    const elsewhere = await app.inject({ method: 'POST', url: '/auth/login', remoteAddress: '203.0.113.9', payload: { login: email, password: PASSWORD } });
    expect(elsewhere.statusCode).toBe(200);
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

  it('lists active plans for platform admins only', async () => {
    const own = await app.inject({ method: 'GET', url: '/platform/plans', headers: auth(platformToken) });
    expect(own.statusCode, own.body).toBe(200);
    const plans = own.json().plans as { code: string; trial_days: number }[];
    expect(plans.map((p) => p.code)).toContain('TRIAL');
    expect(plans.every((p) => typeof p.trial_days === 'number')).toBe(true);

    const { token } = await onboard();
    expect((await app.inject({ method: 'GET', url: '/platform/plans', headers: auth(token) })).statusCode).toBe(403);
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

  it('refuses an expired invitation, and one sent before the access was revoked', async () => {
    const { orgId, token } = await onboard('TRIAL');
    const email = `r-${uniq()}@example.in`;
    const invite = async () => (await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(token), payload: { email, role_code: 'ORG_VIEWER' } })).json().token as string;
    const accept = (invitation: string) => app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: invitation, name: 'Viewer', password: PASSWORD } });
    const [old, used] = [await invite(), await invite()];
    const { userId } = (await accept(used)).json();
    const membership = await app.db.selectFrom('memberships').select('id').where('user_id', '=', userId).executeTakeFirstOrThrow();
    const revoked = await app.inject({ method: 'POST', url: `/orgs/${orgId}/members/${membership.id}/revoke`, headers: auth(token) });
    expect(revoked.statusCode).toBe(200);
    expect((await accept(old)).json().error.code).toBe('INVITATION_EXPIRED');
    // Even with a longer validity it stays older than the revocation.
    await app.db.updateTable('invitations').set({ created_at: new Date(Date.now() - 3_600_000), expires_at: new Date(Date.now() + 3_600_000) }).where('email', '=', email).where('accepted_at', 'is', null).execute();
    expect((await accept(old)).json().error.code).toBe('INVITATION_SUPERSEDED');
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
    expect(thirdRegular.json().error.code).toBe('THIRD_SHIFT_DST_ONLY');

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

  it('lists trade subjects, filtered by trade', async () => {
    const { token } = await onboard('TRIAL');
    const subjectCode = `TT-${uniq()}`;
    await app.db.insertInto('trade_subjects').values({
      cts_trade_id: m.trade2y, course_year: 1, subject_code: subjectCode, name: 'Trade Theory 1',
      assessment_type: 'TRADE_THEORY', max_marks: 100, pass_marks: 33,
    }).execute();

    const res = await app.inject({ method: 'GET', url: `/masters/trade-subjects?trade_id=${m.trade2y}`, headers: auth(token) });
    expect(res.statusCode, res.body).toBe(200);
    const subjects = res.json().subjects as { subject_code: string; cts_trade_id: number; trade_name: string }[];
    const own = subjects.filter((s) => s.subject_code === subjectCode);
    expect(own).toHaveLength(1);
    expect(own[0].trade_name).toBe('Electrician');

    const other = await app.inject({ method: 'GET', url: `/masters/trade-subjects?trade_id=${m.trade6m}`, headers: auth(token) });
    expect(other.json().subjects.some((s: { subject_code: string }) => s.subject_code === subjectCode)).toBe(false);
    expect((await app.inject({ method: 'GET', url: '/masters/trade-subjects?trade_id=abc', headers: auth(token) })).statusCode).toBe(422);
  });

  it('lists exam cycles with their eligibility rules', async () => {
    const { token } = await onboard('TRIAL');
    const code = `AITT-${uniq()}-MAINS`;
    await app.db.insertInto('exam_cycles').values({
      code, name: 'AITT Mains', cycle_type: 'MAINS', eligibility_entry_start: '2026-04-01',
      eligibility_entry_end: '2026-04-30', min_attendance_pct: '80.00', min_fa_pct: '60.00', source_order_reference: 'DGT/2026/1',
    }).execute();
    const res = await app.inject({ method: 'GET', url: '/masters/exam-cycles', headers: auth(token) });
    expect(res.statusCode, res.body).toBe(200);
    const cycle = (res.json().examCycles as { code: string; min_attendance_pct: string; source_order_reference: string }[]).find((c) => c.code === code);
    expect(cycle?.min_attendance_pct).toBe('80.00');
    expect(cycle?.source_order_reference).toBe('DGT/2026/1');
  });
});

describe('platform masters editing', () => {
  const tradeCode = () => `T${uniq().toUpperCase().slice(-6)}`;
  const tradePayload = (code: string) => ({
    dgt_trade_code: code, name: 'Welder', trade_type: 'ENGINEERING', duration_months: 12,
    min_qualification: '10TH', seats_per_unit: 16,
  });
  const cyclePayload = (extra: Record<string, unknown> = {}) => ({
    code: `AITT-${uniq().toUpperCase()}`, name: 'AITT Mains', cycle_type: 'MAINS',
    eligibility_entry_start: '2027-04-01', eligibility_entry_end: '2027-04-30',
    source_order_reference: 'DGT/2027/1', ...extra,
  });

  it('lets only platform admins create and change masters', async () => {
    const { token } = await onboard('TRIAL');
    const res = await app.inject({ method: 'POST', url: '/platform/trades', headers: auth(token), payload: tradePayload(tradeCode()) });
    expect(res.statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/platform/trades', payload: tradePayload(tradeCode()) })).statusCode).toBe(401);
  });

  it('creates and changes a trade', async () => {
    const code = tradeCode();
    const created = await app.inject({
      method: 'POST', url: '/platform/trades', headers: auth(platformToken),
      payload: { ...tradePayload(code), min_age_years: 15, nsqf_level: 4 },
    });
    expect(created.statusCode, created.body).toBe(201);
    const tradeId = created.json().tradeId as number;
    const trades = (await app.inject({ method: 'GET', url: '/masters/trades', headers: auth(platformToken) })).json().trades as { dgt_trade_code: string; min_age_years: number; seats_per_unit: number }[];
    const trade = trades.find((t) => t.dgt_trade_code === code);
    expect(trade?.min_age_years).toBe(15);
    expect(trade?.seats_per_unit).toBe(16);

    expect((await app.inject({ method: 'PATCH', url: `/platform/trades/${tradeId}`, headers: auth(platformToken), payload: { seats_per_unit: 24 } })).statusCode).toBe(200);
    const after = (await app.inject({ method: 'GET', url: '/masters/trades', headers: auth(platformToken) })).json().trades as { dgt_trade_code: string; seats_per_unit: number }[];
    expect(after.find((t) => t.dgt_trade_code === code)?.seats_per_unit).toBe(24);

    expect((await app.inject({ method: 'POST', url: '/platform/trades', headers: auth(platformToken), payload: tradePayload(code) })).statusCode).toBe(409);
    expect((await app.inject({ method: 'PATCH', url: `/platform/trades/${tradeId}`, headers: auth(platformToken), payload: { bogus: 1 } })).statusCode).toBe(422);
    const empty = await app.inject({ method: 'PATCH', url: `/platform/trades/${tradeId}`, headers: auth(platformToken), payload: {} });
    expect(empty.json().error.code).toBe('NOTHING_TO_UPDATE');
    expect((await app.inject({ method: 'PATCH', url: '/platform/trades/99999999', headers: auth(platformToken), payload: { seats_per_unit: 20 } })).statusCode).toBe(404);

    const audit = await app.db.selectFrom('audit_logs').select('action').where('entity_type', '=', 'cts_trade').where('entity_id', '=', tradeId).orderBy('id').execute();
    expect(audit.map((a) => a.action)).toEqual(['TRADE_CREATED', 'TRADE_UPDATED']);
  });

  it('keeps SIDH session-II units valid when a trade duration changes', async () => {
    const createTrade = async (durationMonths: number) => {
      const res = await app.inject({
        method: 'POST', url: '/platform/trades', headers: auth(platformToken),
        payload: { ...tradePayload(tradeCode()), duration_months: durationMonths },
      });
      expect(res.statusCode, res.body).toBe(201);
      return res.json().tradeId as number;
    };
    const { orgId, token } = await onboard('TRIAL');
    const instId = (await app.inject({
      method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: institutePayload(),
    })).json().instituteId as number;
    const base = `/orgs/${orgId}/institutes/${instId}`;
    const shiftId = (await app.inject({
      method: 'POST', url: `${base}/shifts`, headers: auth(token),
      payload: { code: 'S1', name: 'Shift 1', start_time: '08:00', end_time: '13:00' },
    })).json().shiftId as number;
    const createUnit = (tradeId: number, sidhShiftNo: number) => app.inject({
      method: 'POST', url: `${base}/trade-units`, headers: auth(token),
      payload: { cts_trade_id: tradeId, shift_id: shiftId, sidh_shift_no: sidhShiftNo, unit_no: 1, affiliation_body: 'NCVT', sanctioned_seats: 20 },
    });

    const sixMonthTrade = await createTrade(6);
    const sessionIIUnit = await createUnit(sixMonthTrade, 6);
    expect(sessionIIUnit.statusCode, sessionIIUnit.body).toBe(201);
    const blocked = await app.inject({
      method: 'PATCH', url: `/platform/trades/${sixMonthTrade}`, headers: auth(platformToken), payload: { duration_months: 24 },
    });
    expect(blocked.statusCode, blocked.body).toBe(422);
    expect(blocked.json().error.code).toBe('SHIFT_NOT_ALLOWED');
    expect(blocked.json().error.details.tradeUnitId).toBe(sessionIIUnit.json().tradeUnitId);
    const tradeAfter = await app.db.selectFrom('cts_trades').select('duration_months').where('id', '=', sixMonthTrade).executeTakeFirstOrThrow();
    expect(Number(tradeAfter.duration_months)).toBe(6);

    // A trade whose units use session-I shifts can still move to a longer duration.
    const otherTrade = await createTrade(6);
    expect((await createUnit(otherTrade, 1)).statusCode).toBe(201);
    const allowed = await app.inject({
      method: 'PATCH', url: `/platform/trades/${otherTrade}`, headers: auth(platformToken), payload: { duration_months: 24 },
    });
    expect(allowed.statusCode, allowed.body).toBe(200);
    const otherAfter = await app.db.selectFrom('cts_trades').select('duration_months').where('id', '=', otherTrade).executeTakeFirstOrThrow();
    expect(Number(otherAfter.duration_months)).toBe(24);
  });

  it('adds subjects to a trade and enforces the marks rule', async () => {
    const tradeId = (await app.inject({ method: 'POST', url: '/platform/trades', headers: auth(platformToken), payload: tradePayload(tradeCode()) })).json().tradeId as number;
    const base = {
      cts_trade_id: tradeId, course_year: 1, subject_code: 'TT1', name: 'Trade Theory',
      assessment_type: 'TRADE_THEORY', max_marks: 100, pass_marks: 33,
    };
    const created = await app.inject({ method: 'POST', url: '/platform/trade-subjects', headers: auth(platformToken), payload: base });
    expect(created.statusCode, created.body).toBe(201);
    const subjectId = created.json().subjectId as number;

    const unknownTrade = await app.inject({ method: 'POST', url: '/platform/trade-subjects', headers: auth(platformToken), payload: { ...base, cts_trade_id: 99999999 } });
    expect(unknownTrade.json().error.code).toBe('UNKNOWN_TRADE');
    const tooManyMarks = await app.inject({ method: 'POST', url: '/platform/trade-subjects', headers: auth(platformToken), payload: { ...base, pass_marks: 120 } });
    expect(tooManyMarks.statusCode).toBe(422);
    expect(tooManyMarks.json().error.details.constraint).toBe('chk_subject_marks');
    expect((await app.inject({ method: 'PATCH', url: `/platform/trade-subjects/${subjectId}`, headers: auth(platformToken), payload: { max_marks: 20 } })).json().error.code).toBe('RULE_VIOLATION');
    expect((await app.inject({ method: 'PATCH', url: `/platform/trade-subjects/${subjectId}`, headers: auth(platformToken), payload: { pass_marks: 40 } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/platform/trade-subjects', headers: auth(platformToken), payload: base })).statusCode).toBe(409);
    expect((await app.inject({ method: 'PATCH', url: `/platform/trade-subjects/${subjectId}`, headers: auth(platformToken), payload: { cts_trade_id: m.trade2y } })).statusCode).toBe(422);

    const own = (await app.inject({ method: 'GET', url: `/masters/trade-subjects?trade_id=${tradeId}`, headers: auth(platformToken) })).json().subjects as { subject_code: string; pass_marks: number }[];
    expect(own.filter((s) => s.subject_code === 'TT1')).toHaveLength(1);
    expect(own.find((s) => s.subject_code === 'TT1')?.pass_marks).toBe(40);
  });

  it('adds academic sessions and exam cycles with their rules', async () => {
    const sessions = (await app.inject({ method: 'GET', url: '/masters/academic-sessions', headers: auth(platformToken) })).json().sessions as { session_year: number }[];
    const year = Math.max(2000, ...sessions.map((s) => Number(s.session_year))) + 1;
    const created = await app.inject({
      method: 'POST', url: '/platform/academic-sessions', headers: auth(platformToken),
      payload: { session_year: year, session_code: `S${uniq().slice(-6)}`, label: String(year) },
    });
    expect(created.statusCode, created.body).toBe(201);
    const sessionId = created.json().sessionId as number;
    expect((await app.inject({ method: 'PATCH', url: `/platform/academic-sessions/${sessionId}`, headers: auth(platformToken), payload: { label: `Session ${year}` } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/platform/academic-sessions', headers: auth(platformToken), payload: { session_year: year, session_code: `S${uniq().slice(-6)}`, label: 'Dup' } })).statusCode).toBe(409);

    const badWindow = await app.inject({ method: 'POST', url: '/platform/exam-cycles', headers: auth(platformToken), payload: cyclePayload({ eligibility_entry_end: '2027-03-31' }) });
    expect(badWindow.json().error.code).toBe('RULE_VIOLATION');
    const ok = await app.inject({
      method: 'POST', url: '/platform/exam-cycles', headers: auth(platformToken),
      payload: cyclePayload({ cbt_fee_per_trainee: 213, min_attendance_pct: 80, min_fa_pct: 60 }),
    });
    expect(ok.statusCode, ok.body).toBe(201);
    const cycleId = ok.json().cycleId as number;
    const cycle = (await app.inject({ method: 'GET', url: '/masters/exam-cycles', headers: auth(platformToken) })).json().examCycles
      .find((c: { id: number }) => c.id === cycleId);
    expect(cycle.min_attendance_pct).toBe('80.00');
    expect(cycle.cbt_fee_per_trainee).toBe('213.00');
    expect(cycle.cbt_fee_required).toBe(1);
    expect(cycle.practical_fee_required).toBe(1);

    expect((await app.inject({ method: 'PATCH', url: `/platform/exam-cycles/${cycleId}`, headers: auth(platformToken), payload: { min_makeup_attendance_pct: 50 } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PATCH', url: `/platform/exam-cycles/${cycleId}`, headers: auth(platformToken), payload: { min_makeup_attendance_pct: 90 } })).json().error.code).toBe('RULE_VIOLATION');
    expect((await app.inject({ method: 'PATCH', url: `/platform/exam-cycles/${cycleId}`, headers: auth(platformToken), payload: { exam_start_date: '2027-07-10', exam_end_date: '2027-07-01' } })).json().error.code).toBe('RULE_VIOLATION');
    expect((await app.inject({ method: 'PATCH', url: '/platform/exam-cycles/99999999', headers: auth(platformToken), payload: { min_fa_pct: 50 } })).statusCode).toBe(404);
  });
});

describe('seat matrix', () => {
  // The session year is unique, so each test takes the next free year.
  let nextYear = 2049;

  async function setup() {
    const { orgId, token } = await onboard('TRIAL');
    const instId = (await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: institutePayload() })).json().instituteId as number;
    const base = `/orgs/${orgId}/institutes/${instId}`;
    const shiftId = (await app.inject({ method: 'POST', url: `${base}/shifts`, headers: auth(token), payload: { code: 'S1', name: 'Shift 1', start_time: '08:00', end_time: '13:00' } })).json().shiftId;
    const unitId = (await app.inject({
      method: 'POST', url: `${base}/trade-units`, headers: auth(token),
      payload: { cts_trade_id: m.trade2y, shift_id: shiftId, sidh_shift_no: 1, unit_no: 1, affiliation_body: 'NCVT', sanctioned_seats: 20 },
    })).json().tradeUnitId as number;
    const sessionId = (await app.inject({
      method: 'POST', url: '/platform/academic-sessions', headers: auth(platformToken),
      payload: { session_year: nextYear++, session_code: `S${uniq().slice(-6)}`, label: 'Session' },
    })).json().sessionId as number;
    return { orgId, token, instId, base, unitId, sessionId };
  }

  const put = (base: string, token: string, payload: object) =>
    app.inject({ method: 'PUT', url: `${base}/seat-matrix`, headers: auth(token), payload });

  it('saves seats and approved instructors for a session', async () => {
    const { orgId, token, instId, base, unitId, sessionId } = await setup();
    const saved = await put(base, token, { academic_session_id: sessionId, rows: [{ trade_unit_id: unitId, seats_in_matrix: 18, mapped_instructors: 2 }] });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().saved).toBe(1);

    const list = (await app.inject({ method: 'GET', url: `${base}/seat-matrix?session_id=${sessionId}`, headers: auth(token) })).json().seatMatrix;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ trade_unit_id: unitId, seats_in_matrix: 18, mapped_instructors: 2, trade_name: 'Electrician', sanctioned_seats: 20, source: 'MANUAL_ENTRY' });

    // A save replaces the earlier rows of that session instead of adding to them.
    expect((await put(base, token, { academic_session_id: sessionId, rows: [{ trade_unit_id: unitId, seats_in_matrix: 0, mapped_instructors: 0 }] })).statusCode).toBe(200);
    const replaced = (await app.inject({ method: 'GET', url: `${base}/seat-matrix?session_id=${sessionId}`, headers: auth(token) })).json().seatMatrix;
    expect(replaced).toHaveLength(1);
    expect(replaced[0].seats_in_matrix).toBe(0);

    const audit = await app.db.selectFrom('audit_logs').select('action').where('institute_id', '=', instId).where('action', '=', 'SEAT_MATRIX_SAVED').execute();
    expect(audit).toHaveLength(2);
    expect(orgId).toBeGreaterThan(0);
  });

  it('refuses a matrix that breaks the rules', async () => {
    const { token, base, unitId, sessionId } = await setup();
    const above = await put(base, token, { academic_session_id: sessionId, rows: [{ trade_unit_id: unitId, seats_in_matrix: 21, mapped_instructors: 2 }] });
    expect(above.statusCode).toBe(422);
    expect(above.json().error.code).toBe('MATRIX_ABOVE_SANCTIONED');

    const noInstructor = await put(base, token, { academic_session_id: sessionId, rows: [{ trade_unit_id: unitId, seats_in_matrix: 5, mapped_instructors: 0 }] });
    expect(noInstructor.json().error.code).toBe('MATRIX_NO_INSTRUCTOR');

    const twice = await put(base, token, {
      academic_session_id: sessionId,
      rows: [{ trade_unit_id: unitId, seats_in_matrix: 10, mapped_instructors: 1 }, { trade_unit_id: unitId, seats_in_matrix: 10, mapped_instructors: 1 }],
    });
    expect(twice.json().error.code).toBe('DUPLICATE_UNIT');

    expect((await put(base, token, { academic_session_id: sessionId, rows: [{ trade_unit_id: 99999999, seats_in_matrix: 10, mapped_instructors: 1 }] })).json().error.code).toBe('UNKNOWN_TRADE_UNIT');
    expect((await put(base, token, { academic_session_id: 99999999, rows: [] })).json().error.code).toBe('UNKNOWN_SESSION');
    expect((await put(base, token, { academic_session_id: sessionId, rows: [{ trade_unit_id: unitId, seats_in_matrix: -1, mapped_instructors: 1 }] })).statusCode).toBe(422);
  });

  it('lets a clerk read the matrix but not change it', async () => {
    const { orgId, token, instId, base, unitId, sessionId } = await setup();
    const clerk = await inviteAndAccept(orgId, token, 'CLERK', instId);
    expect((await put(base, token, { academic_session_id: sessionId, rows: [{ trade_unit_id: unitId, seats_in_matrix: 16, mapped_instructors: 1 }] })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `${base}/seat-matrix?session_id=${sessionId}`, headers: auth(clerk) })).statusCode).toBe(200);
    expect((await put(base, clerk, { academic_session_id: sessionId, rows: [] })).statusCode).toBe(403);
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
      .selectFrom('state_reservation_rules as r').innerJoin('states as s', 's.id', 'r.state_id').select(({ fn }) => fn.sum<string>('r.percentage').as('total'))
      .where('s.code', '=', 'BR').where('r.admission_year', '=', 2026).where('r.reservation_category_id', 'is not', null).executeTakeFirstOrThrow();
    expect(Number(split.total)).toBe(100);
  });
});

describe('review fixes', () => {
  async function setupOrg() {
    const { orgId, token } = await onboard('TRIAL');
    const instId = (await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes`, headers: auth(token), payload: institutePayload() })).json().instituteId;
    return { orgId, token, instId };
  }
  const membershipOf = async (orgId: number, token: string, role: string) =>
    (await app.inject({ method: 'GET', url: `/orgs/${orgId}/members`, headers: auth(token) })).json().members.find((x: { role_code: string; status: string }) => x.role_code === role && x.status === 'ACTIVE');

  it('does not let an invitation undo a later revocation', async () => {
    const { orgId, token, instId } = await setupOrg();
    const email = `rv-${uniq()}@example.in`;
    const first = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(token), payload: { email, role_code: 'CLERK', institute_id: instId } });
    await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: first.json().token, name: 'Clerk', password: PASSWORD } });
    const second = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(token), payload: { email, role_code: 'CLERK', institute_id: instId } });
    const m = await membershipOf(orgId, token, 'CLERK');
    expect((await app.inject({ method: 'POST', url: `/orgs/${orgId}/members/${m.id}/revoke`, headers: auth(token) })).statusCode).toBe(200);
    const reuse = await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: second.json().token, name: 'Clerk', password: PASSWORD } });
    expect(reuse.statusCode).toBe(410);
    // An invitation issued after the revocation does restore access, and is audited as a reactivation
    const third = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(token), payload: { email, role_code: 'CLERK', institute_id: instId } });
    expect((await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: third.json().token, name: 'Clerk', password: PASSWORD } })).statusCode).toBe(200);
    const audit = await app.db.selectFrom('audit_logs').select('action').where('organization_id', '=', orgId).where('action', '=', 'MEMBERSHIP_REACTIVATED').execute();
    expect(audit).toHaveLength(1);
  });

  it('throttles password guessing through invitation acceptance', async () => {
    const { orgId, token, instId } = await setupOrg();
    const email = `gs-${uniq()}@example.in`;
    const a = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(token), payload: { email, role_code: 'CLERK', institute_id: instId } });
    await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: a.json().token, name: 'Clerk', password: PASSWORD } });
    const b = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(token), payload: { email, role_code: 'INSTRUCTOR', institute_id: instId } });
    for (let i = 0; i < 5; i++) {
      const r = await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: b.json().token, name: 'Xy', password: `wrong-guess-${i}x` } });
      expect(r.statusCode).toBe(401);
    }
    const blocked = await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: b.json().token, name: 'Xy', password: PASSWORD } });
    expect(blocked.statusCode).toBe(429);
  });

  it('refuses invitations into a suspended organization', async () => {
    const { orgId, token, instId } = await setupOrg();
    const inv = await app.inject({ method: 'POST', url: `/orgs/${orgId}/invitations`, headers: auth(token), payload: { email: `sp-${uniq()}@example.in`, role_code: 'CLERK', institute_id: instId } });
    await app.db.updateTable('organizations').set({ status: 'SUSPENDED' }).where('id', '=', orgId).execute();
    const res = await app.inject({ method: 'POST', url: '/auth/invitations/accept', payload: { token: inv.json().token, name: 'Cc', password: PASSWORD } });
    expect(res.json().error.code).toBe('ORGANIZATION_READ_ONLY');
    // and blocks writes for existing members, while reads still work
    expect((await app.inject({ method: 'GET', url: `/orgs/${orgId}`, headers: auth(token) })).statusCode).toBe(200);
    const write = await app.inject({ method: 'PATCH', url: `/orgs/${orgId}`, headers: auth(token), payload: { display_name: 'New Name' } });
    expect(write.json().error.code).toBe('ORGANIZATION_READ_ONLY');
  });

  it('keeps at least one organization administrator', async () => {
    const { orgId, token } = await setupOrg();
    const viewer = await inviteAndAccept(orgId, token, 'ORG_VIEWER', null);
    const vm = await membershipOf(orgId, token, 'ORG_VIEWER');
    const perm = await app.db.selectFrom('permissions').select('id').where('code', '=', 'members.manage').executeTakeFirstOrThrow();
    const adminUser = await app.db.selectFrom('memberships').select('user_id').where('id', '=', (await membershipOf(orgId, token, 'ORG_ADMIN')).id).executeTakeFirstOrThrow();
    await app.db.insertInto('membership_permission_overrides').values({ membership_id: vm.id, permission_id: perm.id, effect: 'GRANT', granted_by: adminUser.user_id }).execute();
    const admin = await membershipOf(orgId, token, 'ORG_ADMIN');
    const res = await app.inject({ method: 'POST', url: `/orgs/${orgId}/members/${admin.id}/revoke`, headers: auth(viewer) });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('LAST_ADMIN');
  });

  it('applies trade-unit rules on edit too', async () => {
    const { orgId, token, instId } = await setupOrg();
    const base = `/orgs/${orgId}/institutes/${instId}`;
    const shiftId = (await app.inject({ method: 'POST', url: `${base}/shifts`, headers: auth(token), payload: { code: 'S1', name: 'S1', start_time: '08:00', end_time: '13:00' } })).json().shiftId;
    const unitId = (await app.inject({ method: 'POST', url: `${base}/trade-units`, headers: auth(token), payload: { cts_trade_id: m.trade2y, shift_id: shiftId, sidh_shift_no: 1, unit_no: 1, affiliation_body: 'NCVT', sanctioned_seats: 20 } })).json().tradeUnitId;
    const to7 = await app.inject({ method: 'PATCH', url: `${base}/trade-units/${unitId}`, headers: auth(token), payload: { sidh_shift_no: 7 } });
    expect(to7.json().error.code).toBe('SHIFT_NOT_ALLOWED');
    const to3 = await app.inject({ method: 'PATCH', url: `${base}/trade-units/${unitId}`, headers: auth(token), payload: { sidh_shift_no: 3 } });
    expect(to3.json().error.code).toBe('THIRD_SHIFT_DST_ONLY');
    expect((await app.inject({ method: 'PATCH', url: `${base}/trade-units/${unitId}`, headers: auth(token), payload: { status: 'DE_AFFILIATED' } })).json().error.code).toBe('ORDER_REQUIRED');
    expect((await app.inject({ method: 'PATCH', url: `${base}/trade-units/${unitId}`, headers: auth(token), payload: { status: 'DE_AFFILIATED', affiliation_order_ref: 'DGT/2026/9' } })).statusCode).toBe(200);
    const revive = await app.inject({ method: 'PATCH', url: `${base}/trade-units/${unitId}`, headers: auth(token), payload: { status: 'ACTIVE' } });
    expect(revive.json().error.code).toBe('UNIT_DE_AFFILIATED');
    // shift 8 (6-month session II third shift) needs DST
    const s8 = await app.inject({ method: 'POST', url: `${base}/trade-units`, headers: auth(token), payload: { cts_trade_id: m.trade6m, shift_id: shiftId, sidh_shift_no: 8, unit_no: 1, affiliation_body: 'NCVT', sanctioned_seats: 20 } });
    expect(s8.json().error.code).toBe('THIRD_SHIFT_DST_ONLY');
  });

  it('does not change training_mode when a DST trade unit is partially updated', async () => {
    const { orgId, token, instId } = await setupOrg();
    const base = `/orgs/${orgId}/institutes/${instId}`;
    const shiftId = (await app.inject({ method: 'POST', url: `${base}/shifts`, headers: auth(token), payload: { code: 'S1', name: 'Shift 1', start_time: '08:00', end_time: '13:00' } })).json().shiftId;
    const createUnit = (extra: Record<string, unknown>) => app.inject({
      method: 'POST', url: `${base}/trade-units`, headers: auth(token),
      payload: { cts_trade_id: m.trade2y, shift_id: shiftId, unit_no: 1, affiliation_body: 'NCVT', sanctioned_seats: 20, ...extra },
    });
    const units = async () => (await app.inject({ method: 'GET', url: `${base}/trade-units`, headers: auth(token) })).json().tradeUnits as
      { id: number; unit_no: number; sidh_shift_no: number; training_mode: string }[];

    const dst = await createUnit({ sidh_shift_no: 1, unit_no: 1, training_mode: 'DST' });
    expect(dst.statusCode, dst.body).toBe(201);
    const dstId = dst.json().tradeUnitId as number;
    const patchDst = await app.inject({ method: 'PATCH', url: `${base}/trade-units/${dstId}`, headers: auth(token), payload: { unit_no: 2 } });
    expect(patchDst.statusCode, patchDst.body).toBe(200);
    expect((await units()).find((u) => u.id === dstId)).toMatchObject({ unit_no: 2, sidh_shift_no: 1, training_mode: 'DST' });

    const thirdDst = await createUnit({ sidh_shift_no: 3, unit_no: 3, training_mode: 'DST' });
    expect(thirdDst.statusCode, thirdDst.body).toBe(201);
    const thirdId = thirdDst.json().tradeUnitId as number;
    const patchThird = await app.inject({ method: 'PATCH', url: `${base}/trade-units/${thirdId}`, headers: auth(token), payload: { unit_no: 4 } });
    expect(patchThird.statusCode, patchThird.body).toBe(200);
    expect((await units()).find((u) => u.id === thirdId)).toMatchObject({ unit_no: 4, sidh_shift_no: 3, training_mode: 'DST' });

    // Explicitly switching back is still refused for a third-shift unit.
    const switchBack = await app.inject({ method: 'PATCH', url: `${base}/trade-units/${thirdId}`, headers: auth(token), payload: { training_mode: 'REGULAR' } });
    expect(switchBack.statusCode).toBe(422);
    expect(switchBack.json().error.code).toBe('THIRD_SHIFT_DST_ONLY');
    expect((await units()).find((u) => u.id === thirdId)).toMatchObject({ training_mode: 'DST' });

    // Creating without training_mode still uses the documented REGULAR default.
    const regular = await createUnit({ sidh_shift_no: 2, unit_no: 5 });
    expect(regular.statusCode, regular.body).toBe(201);
    expect((await units()).find((u) => u.id === regular.json().tradeUnitId)).toMatchObject({ training_mode: 'REGULAR' });
  });

  it('allows reads but refuses writes when a trial or paid period has ended', async () => {
    const trial = await onboard('TRIAL');
    const trialInst = (await app.inject({ method: 'POST', url: `/orgs/${trial.orgId}/institutes`, headers: auth(trial.token), payload: institutePayload() })).json().instituteId as number;
    await app.db.updateTable('subscriptions').set({ trial_ends_at: new Date(Date.now() - 60_000) }).where('organization_id', '=', trial.orgId).execute();

    expect((await app.inject({ method: 'GET', url: `/orgs/${trial.orgId}`, headers: auth(trial.token) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/orgs/${trial.orgId}/institutes/${trialInst}`, headers: auth(trial.token) })).statusCode).toBe(200);
    const trialEdit = await app.inject({ method: 'PATCH', url: `/orgs/${trial.orgId}`, headers: auth(trial.token), payload: { display_name: 'Expired trial edit' } });
    expect(trialEdit.statusCode, trialEdit.body).toBe(403);
    expect(trialEdit.json().error.code).toBe('NO_SUBSCRIPTION');
    const trialShift = await app.inject({
      method: 'POST', url: `/orgs/${trial.orgId}/institutes/${trialInst}/shifts`, headers: auth(trial.token),
      payload: { code: 'S1', name: 'Shift 1', start_time: '08:00', end_time: '13:00' },
    });
    expect(trialShift.statusCode, trialShift.body).toBe(403);
    expect(trialShift.json().error.code).toBe('NO_SUBSCRIPTION');
    const trialInstitute = await app.inject({ method: 'POST', url: `/orgs/${trial.orgId}/institutes`, headers: auth(trial.token), payload: institutePayload() });
    expect(trialInstitute.statusCode, trialInstitute.body).toBe(403);
    expect(trialInstitute.json().error.code).toBe('NO_SUBSCRIPTION');
    const trialInvite = await app.inject({
      method: 'POST', url: `/orgs/${trial.orgId}/invitations`, headers: auth(trial.token),
      payload: { email: `expired-${uniq()}@example.in`, role_code: 'CLERK', institute_id: trialInst },
    });
    expect(trialInvite.statusCode, trialInvite.body).toBe(403);
    expect(trialInvite.json().error.code).toBe('NO_SUBSCRIPTION');

    const paid = await onboard('ONE');
    const pastStart = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    const endedDaysAgo = (days: number) => app.db
      .updateTable('subscriptions')
      .set({ current_period_start: pastStart, current_period_end: new Date(Date.now() - days * 86400000).toISOString().slice(0, 10) })
      .where('organization_id', '=', paid.orgId)
      .execute();
    // The 7 grace days after the paid period still allow work; the 8th does not.
    await endedDaysAgo(7);
    expect((await app.inject({ method: 'PATCH', url: `/orgs/${paid.orgId}`, headers: auth(paid.token), payload: { display_name: 'Grace edit' } })).statusCode).toBe(200);
    await endedDaysAgo(8);
    expect((await app.inject({ method: 'GET', url: `/orgs/${paid.orgId}`, headers: auth(paid.token) })).statusCode).toBe(200);
    const paidWrite = await app.inject({ method: 'PATCH', url: `/orgs/${paid.orgId}`, headers: auth(paid.token), payload: { display_name: 'Expired paid edit' } });
    expect(paidWrite.statusCode, paidWrite.body).toBe(403);
    expect(paidWrite.json().error.code).toBe('NO_SUBSCRIPTION');

    const expired = await onboard('TRIAL');
    await app.db.updateTable('subscriptions').set({ status: 'EXPIRED' }).where('organization_id', '=', expired.orgId).execute();
    expect((await app.inject({ method: 'GET', url: `/orgs/${expired.orgId}`, headers: auth(expired.token) })).statusCode).toBe(200);
    const expiredWrite = await app.inject({ method: 'PATCH', url: `/orgs/${expired.orgId}`, headers: auth(expired.token), payload: { display_name: 'Expired status edit' } });
    expect(expiredWrite.statusCode, expiredWrite.body).toBe(403);
    expect(expiredWrite.json().error.code).toBe('NO_SUBSCRIPTION');
  });

  it('rejects bad input instead of failing with 500', async () => {
    const { orgId, token, instId } = await setupOrg();
    const mis = await app.inject({ method: 'PATCH', url: `/orgs/${orgId}/institutes/${instId}`, headers: auth(token), payload: { mis_code: 'GR99999999' } });
    expect(mis.statusCode).toBe(422);
    const badDate = await app.inject({ method: 'PATCH', url: `/orgs/${orgId}/institutes/${instId}`, headers: auth(token), payload: { affiliation_valid_until: '2026-02-30' } });
    expect(badDate.statusCode).toBe(422);
    const badQuery = await app.inject({ method: 'GET', url: `/orgs/${orgId}/members?institute_id=abc`, headers: auth(token) });
    expect(badQuery.statusCode).toBe(422);
  });

  it('lets a DENY override beat a role grant, audits the refusal, and blocks viewer writes', async () => {
    const { orgId, token, instId } = await setupOrg();
    const principal = await inviteAndAccept(orgId, token, 'PRINCIPAL', instId);
    const pm = await membershipOf(orgId, token, 'PRINCIPAL');
    const perm = await app.db.selectFrom('permissions').select('id').where('code', '=', 'setup.manage').executeTakeFirstOrThrow();
    const adminUser = await app.db.selectFrom('memberships').select('user_id').where('id', '=', (await membershipOf(orgId, token, 'ORG_ADMIN')).id).executeTakeFirstOrThrow();
    await app.db.insertInto('membership_permission_overrides').values({ membership_id: pm.id, permission_id: perm.id, effect: 'DENY', granted_by: adminUser.user_id }).execute();
    const res = await app.inject({ method: 'POST', url: `/orgs/${orgId}/institutes/${instId}/shifts`, headers: auth(principal), payload: { code: 'S9', name: 'S9', start_time: '08:00', end_time: '13:00' } });
    expect(res.statusCode).toBe(403);
    const denied = await app.db.selectFrom('audit_logs').select(['action', 'outcome']).where('organization_id', '=', orgId).where('action', '=', 'PERMISSION_DENIED').execute();
    expect(denied.length).toBeGreaterThanOrEqual(1);
    const viewer = await inviteAndAccept(orgId, token, 'ORG_VIEWER', null);
    expect((await app.inject({ method: 'PATCH', url: `/orgs/${orgId}`, headers: auth(viewer), payload: { display_name: 'Viewer Edit' } })).statusCode).toBe(403);
  });
});
