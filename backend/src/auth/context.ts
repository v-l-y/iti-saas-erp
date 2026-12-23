import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import type { Config } from '../config.js';
import type { Database } from '../db/index.js';
import { AppError, forbidden, unauthorized } from '../errors.js';
import { MODULE_FEATURES } from '../services/billing.js';
import { sha256 } from './crypto.js';

export interface AuthUser {
  id: number;
  name: string;
  userType: 'STAFF' | 'STUDENT' | 'PLATFORM';
  sessionId: number;
  mfaEnabled: boolean;
  /** The password was entered recently enough for a sensitive action. */
  steppedUp: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
  interface FastifyInstance {
    db: Database;
    subscriptionGraceDays: number;
  }
}

/** Routes that work without signing in. Every other route answers 401 before it looks anything up. */
const PUBLIC_ROUTES = new Set([
  '/health', '/auth/login', '/auth/invitations/accept', '/auth/password/forgot', '/auth/password/reset', '/files/:fileId',
]);

/**
 * Sensitive actions: money that leaves or is written off, who may do what, a customer's status, and the full
 * record of a trainee. They need the password again when it was entered more than STEP_UP_MINUTES ago.
 */
export const STEP_UP_ROUTES = new Set([
  'POST /orgs/:orgId/institutes/:instId/fee-waivers/:waiverId/approve',
  'POST /orgs/:orgId/institutes/:instId/fee-adjustments/:adjustmentId/approve',
  'POST /orgs/:orgId/institutes/:instId/fee-refunds/:refundId/approve',
  'POST /orgs/:orgId/institutes/:instId/fee-refunds/:refundId/pay',
  'POST /orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/approve',
  'POST /orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/execute',
  'POST /orgs/:orgId/institutes/:instId/fee-accounts/:accountId/settlement',
  'POST /orgs/:orgId/roles',
  'PATCH /orgs/:orgId/roles/:roleId',
  'PUT /orgs/:orgId/members/:membershipId/permissions',
  'GET /orgs/:orgId/students/:studentId/export',
  'POST /orgs/:orgId/students/:studentId/erase',
  'POST /platform/organizations/:orgId/status',
]);

/** Reads "Authorization: Bearer <token>" and attaches the signed-in user; refuses the call if there is none. */
export function registerAuth(app: FastifyInstance, config: Config) {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request) => {
    request.user = await signedInUser(request);
    if (!request.user && !request.is404 && request.method !== 'OPTIONS' && !PUBLIC_ROUTES.has(request.routeOptions.url ?? '')) throw unauthorized();
    if (config.STEP_UP_MINUTES > 0 && request.user && !request.user.steppedUp && STEP_UP_ROUTES.has(`${request.method} ${request.routeOptions.url}`)) {
      throw new AppError(403, 'STEP_UP_REQUIRED', 'Enter your password again for this action');
    }
  });

  async function signedInUser(request: FastifyRequest): Promise<AuthUser | null> {
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) return null;
    const token = header.slice(7).trim();
    if (!token) return null;
    const row = await app.db
      .selectFrom('auth_sessions as s')
      .innerJoin('users as u', 'u.id', 's.user_id')
      .select(['s.id as sessionId', 'u.id as userId', 'u.name', 'u.user_type', 'u.status', 'u.mfa_enabled_at', sql<number>`COALESCE(s.step_up_until > UTC_TIMESTAMP(), 0)`.as('steppedUp')])
      .where('s.token_hash', '=', sha256(token))
      .where('s.revoked_at', 'is', null)
      .where('s.expires_at', '>', sql<Date>`UTC_TIMESTAMP()`)
      .executeTakeFirst();
    if (!row || row.status !== 'ACTIVE') return null;
    // Touch last_seen_at at most every SESSION_TOUCH_SECONDS, so reads do not turn into writes.
    await app.db
      .updateTable('auth_sessions')
      .set({ last_seen_at: sql<Date>`UTC_TIMESTAMP()` })
      .where('id', '=', row.sessionId)
      .where((eb) => eb.or([
        eb('last_seen_at', 'is', null),
        eb('last_seen_at', '<', sql<Date>`UTC_TIMESTAMP() - INTERVAL ${config.SESSION_TOUCH_SECONDS} SECOND`),
      ]))
      .execute();
    return { id: Number(row.userId), name: row.name, userType: row.user_type, sessionId: Number(row.sessionId), mfaEnabled: row.mfa_enabled_at !== null, steppedUp: Boolean(Number(row.steppedUp)) };
  }
}

export function requireUser(request: FastifyRequest): AuthUser {
  if (!request.user) throw unauthorized();
  return request.user;
}

export function requirePlatformAdmin(request: FastifyRequest): AuthUser {
  const user = requireUser(request);
  if (user.userType !== 'PLATFORM') throw forbidden('Platform administrators only');
  return user;
}

/**
 * A subscription counts as live only while its status is live AND its trial, or its paid period plus
 * the grace days, has not ended. The generated live_org_id only checks the status, and the worker may
 * be late, so authorization must check the dates itself.
 */
export async function hasLiveSubscription(db: Database, organizationId: number, graceDays: number): Promise<boolean> {
  const subscription = await db
    .selectFrom('subscriptions')
    .select('id')
    .where('organization_id', '=', organizationId)
    .where('live_org_id', 'is not', null)
    .where((eb) =>
      eb.or([
        eb.and([
          eb('status', '=', 'TRIALING'),
          eb('trial_ends_at', '>', sql<Date>`UTC_TIMESTAMP()`),
        ]),
        eb.and([
          eb('status', 'in', ['ACTIVE', 'PAST_DUE']),
          eb('current_period_end', '>=', sql<string>`UTC_DATE() - INTERVAL ${graceDays} DAY`),
        ]),
      ]),
    )
    .executeTakeFirst();
  return subscription !== undefined;
}

export interface Access {
  organizationId: number;
  instituteId: number | null;
  permissions: Set<string>;
  /** True when at least one membership covers the whole organization. */
  orgWide: boolean;
  /** Institutes the user can reach in this organization; null = all of them. */
  instituteIds: number[] | null;
  readOnly: boolean;
}

/**
 * Work out what the signed-in user may do in an organization (and optionally one institute).
 * Grants come only from ACTIVE memberships: organization-wide ones apply everywhere,
 * institute ones only to that institute. A DENY override beats any grant.
 */
export async function loadAccess(db: Database, userId: number, organizationId: number, instituteId: number | null): Promise<Access> {
  const org = await db
    .selectFrom('organizations')
    .select(['id', 'status'])
    .where('id', '=', organizationId)
    .executeTakeFirst();
  if (!org) throw new AppError(404, 'NOT_FOUND', 'Organization not found');

  const memberships = await db
    .selectFrom('memberships')
    .select(['id', 'institute_id', 'role_id'])
    .where('user_id', '=', userId)
    .where('organization_id', '=', organizationId)
    .where('status', '=', 'ACTIVE')
    .execute();

  if (memberships.length === 0) throw forbidden('You are not a member of this organization');

  const orgWide = memberships.some((m) => m.institute_id === null);
  const instituteIds = orgWide ? null : [...new Set(memberships.map((m) => Number(m.institute_id)))];

  if (instituteId !== null) {
    const inst = await db
      .selectFrom('institutes')
      .select('id')
      .where('id', '=', instituteId)
      .where('organization_id', '=', organizationId)
      .executeTakeFirst();
    if (!inst) throw new AppError(404, 'NOT_FOUND', 'Institute not found');
    if (!orgWide && !instituteIds!.includes(instituteId)) throw forbidden('You have no role in this institute');
  }

  // Memberships that apply here: org-wide always; institute ones only for the requested institute
  // (when no institute is requested, only org-wide memberships count for org-level actions).
  const applicable = memberships.filter((m) => m.institute_id === null || (instituteId !== null && Number(m.institute_id) === instituteId));

  const permissions = new Set<string>();
  if (applicable.length > 0) {
    const grants = await db
      .selectFrom('role_permissions as rp')
      .innerJoin('permissions as p', 'p.id', 'rp.permission_id')
      .select('p.code')
      .where('rp.role_id', 'in', applicable.map((m) => m.role_id))
      .execute();
    grants.forEach((g) => permissions.add(g.code));

    const overrides = await db
      .selectFrom('membership_permission_overrides as o')
      .innerJoin('permissions as p', 'p.id', 'o.permission_id')
      .select(['p.code', 'o.effect'])
      .where('o.membership_id', 'in', applicable.map((m) => m.id))
      .execute();
    overrides.filter((o) => o.effect === 'GRANT').forEach((o) => permissions.add(o.code));
    overrides.filter((o) => o.effect === 'DENY').forEach((o) => permissions.delete(o.code));
  }

  return {
    organizationId,
    instituteId,
    permissions,
    orgWide,
    instituteIds,
    readOnly: org.status === 'SUSPENDED' || org.status === 'CANCELLED',
  };
}

/** Load access and require one permission. A suspended, cancelled or unpaid organization can still read everything. */
export async function authorize(
  request: FastifyRequest,
  organizationId: number,
  instituteId: number | null,
  permission: string,
): Promise<{ user: AuthUser; access: Access }> {
  const user = requireUser(request);
  const access = await loadAccess(request.server.db, user.id, organizationId, instituteId);
  if (!access.permissions.has(permission)) {
    // Keep evidence of refused actions (not of plain non-membership, which loadAccess already refused).
    await request.server.db
      .insertInto('audit_logs')
      .values({
        organization_id: organizationId, institute_id: instituteId, user_id: user.id,
        action: 'PERMISSION_DENIED', outcome: 'DENIED', new_data: JSON.stringify({ permission, method: request.method, url: request.url.slice(0, 200) }),
        ip_address: request.ip?.slice(0, 45) ?? null, request_id: String(request.id).slice(0, 36),
      })
      .execute();
    throw forbidden();
  }
  const reads = permission.endsWith('.view') || request.method === 'GET';
  if (access.readOnly && !reads) {
    throw new AppError(403, 'ORGANIZATION_READ_ONLY', 'This organization is suspended; changes are not allowed');
  }
  if (!reads && !(await hasLiveSubscription(request.server.db, organizationId, request.server.subscriptionGraceDays))) {
    throw new AppError(403, 'NO_SUBSCRIPTION', 'This organization has no active subscription');
  }
  // A module switched off in the plan stays readable, so a customer never loses sight of its own data.
  const feature = reads ? undefined : MODULE_FEATURES[permission.split('.')[0]!];
  if (feature) {
    const off = await request.server.db.selectFrom('subscriptions as s').innerJoin('plan_features as f', 'f.plan_id', 's.plan_id').select('f.feature_code').where('s.live_org_id', '=', organizationId).where('f.feature_code', '=', feature).where('f.is_enabled', '=', 0).executeTakeFirst();
    if (off) throw new AppError(403, 'FEATURE_NOT_IN_PLAN', 'This module is not part of your plan; existing data can still be read', { feature });
  }
  return { user, access };
}
