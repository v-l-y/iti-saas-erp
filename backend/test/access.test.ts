import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTraining } from './class.js';
import { makeWorld } from './helpers.js';

/**
 * Every route of docs/API.md, called by every built-in role, by another organization and without a sign-in.
 * A role without the permission named in the documentation gets 403; a role with it gets past that check
 * (then 404 or 422, because most ids and bodies sent here are not real ones).
 */
interface Route { method: string; path: string; permission: string }
const routes: Route[] = [...readFileSync(join(import.meta.dirname, '../../docs/API.md'), 'utf8')
  .matchAll(/^\| (GET|POST|PUT|PATCH|DELETE) \| `([^`]+)` \| ([^|]+) \|/gm)]
  .map((m) => ({ method: m[1]!, path: m[2]!, permission: m[3]!.trim() }));
const orgRoutes = routes.filter((r) => r.path.startsWith('/orgs/'));

const ORG_ROLES = ['ORG_ADMIN', 'ORG_VIEWER'];
const INSTITUTE_ROLES = ['PRINCIPAL', 'ACCOUNTANT', 'CLERK', 'INSTRUCTOR'];
const ROLES = [...ORG_ROLES, ...INSTITUTE_ROLES];

/** Without an institute in the path these still belong to one: that of the student, the member or the structure, or the lists show only it. */
const OF_AN_INSTITUTE = /^\w+ \/orgs\/:orgId\/(students|invitations|fee-structures\/|members\/|fee-reports)|^GET \/orgs\/:orgId\/(institutes$|members\?|audit-logs|fee-heads|fee-structures)/;

let w: Awaited<ReturnType<typeof makeWorld>>;
let params: Record<string, string>;
let bodies: Record<string, object>;
const tokens: Record<string, string> = {};
const granted: Record<string, Set<string>> = {};

beforeAll(async () => {
  w = await makeWorld();
  const training = await makeTraining(w);
  const c = await training.makeClass(1);
  const student = await w.app.db.selectFrom('students').select('id').where('organization_id', '=', c.orgId).executeTakeFirstOrThrow();
  const { feeHeadId } = await training.ok('POST', `/orgs/${c.orgId}/fee-heads`, c.admin, { head_code: 'TUITION', head_name: 'Tuition' });
  const { feeStructureId } = await training.ok('POST', `${c.base}/fee-structures`, c.admin, {
    cts_trade_id: w.m.trade2y, structure_code: 'ACCESS', structure_name: 'Access', effective_from: '2025-08-01', items: [{ fee_head_id: feeHeadId, course_year: 1, amount: 100 }],
  });
  for (const role of ROLES) {
    tokens[role] = (await w.inviteAndAccept(c.orgId, c.admin, role, ORG_ROLES.includes(role) ? null : c.instId)).token;
    const rows = await w.app.db.selectFrom('roles as r').innerJoin('role_permissions as rp', 'rp.role_id', 'r.id').innerJoin('permissions as p', 'p.id', 'rp.permission_id')
      .select('p.code').where('r.code', '=', role).where('r.organization_id', 'is', null).execute();
    granted[role] = new Set(rows.map((r) => r.code));
  }
  const leaver = await w.inviteAndAccept(c.orgId, c.admin, 'INSTRUCTOR', c.instId);
  const membership = await w.app.db.selectFrom('memberships').select('id').where('user_id', '=', leaver.userId).executeTakeFirstOrThrow();
  tokens.STRANGER = (await w.onboard('TRIAL')).token;
  params = {
    orgId: String(c.orgId), instId: String(c.instId), studentId: String(student.id), structureId: String(feeStructureId), membershipId: String(membership.id),
    kind: 'mou', workDate: '2025-09-02', courseYear: '1', ruleCode: 'FEE_DUE',
  };
  bodies = {
    'POST /orgs/:orgId/fee-structures/:structureId/copy': { institute_id: c.instId },
    'POST /orgs/:orgId/invitations': { email: 'someone@example.in', role_code: 'INSTRUCTOR', institute_id: c.instId },
    'POST /orgs/:orgId/students': {
      home_institute_id: c.instId, full_name: 'Nobody', father_name: 'Father', mother_name: 'Mother', date_of_birth: '2007-01-15', gender: 'MALE', reservation_category_id: training.categoryId,
      sidh_highest_qualification: '10TH', mobile: '9000000001', address_line: 'Main Road', village_city: 'Patna', district_id: 999_999_999, state_id: w.m.stateId, pin_code: '800001',
    },
  };
}, 60_000);
afterAll(() => w.app.close());

async function status(route: Route, token: string | null, own: Record<string, string> = params): Promise<number> {
  const url = route.path.split('?')[0]!.replace(/:(\w+)/g, (_, name: string) => own[name] ?? '999999999');
  const res = await w.inject(route.method, url, token, ['GET', 'DELETE'].includes(route.method) ? undefined : bodies[`${route.method} ${route.path}`] ?? {});
  return res.statusCode;
}

function mayUse(role: string, route: Route): boolean {
  const permission = /^`([a-z.]+)`/.exec(route.permission)?.[1];
  if (!permission) return true; // any member
  const inScope = ORG_ROLES.includes(role) || route.path.includes(':instId') || OF_AN_INSTITUTE.test(`${route.method} ${route.path}`);
  const orgWideOnly = INSTITUTE_ROLES.includes(role) && route.permission.endsWith('org-wide');
  return inScope && !orgWideOnly && granted[role]!.has(permission);
}

describe('access of every role to every route', () => {
  it('reads the documented routes', () => {
    expect(orgRoutes.length).toBeGreaterThan(150);
    expect(routes.some((r) => r.path.startsWith('/platform/'))).toBe(true);
  });

  it.each(ROLES)('%s can do what the documentation says, and nothing else', async (role) => {
    const wrong: string[] = [];
    for (const route of orgRoutes) {
      const got = await status(route, tokens[role]!);
      if ((got !== 403) !== mayUse(role, route)) wrong.push(`${route.method} ${route.path}: ${got}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it('refuses another organization and a caller without a sign-in', async () => {
    const wrong: string[] = [];
    for (const route of orgRoutes) {
      const [stranger, nobody] = [await status(route, tokens.STRANGER!), await status(route, null)];
      if (![403, 404].includes(stranger) || nobody !== 401) wrong.push(`${route.method} ${route.path}: ${stranger}, ${nobody}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it('keeps the platform screens for the platform team', async () => {
    const wrong: string[] = [];
    for (const route of routes.filter((r) => r.path.startsWith('/platform/'))) {
      const got = [await status(route, tokens.ORG_ADMIN!), await status(route, null), await status(route, w.platformToken, {})];
      if (got[0] !== 403 || got[1] !== 401 || got[2] === 403) wrong.push(`${route.method} ${route.path}: ${got.join(', ')}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});
