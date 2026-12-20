import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import type { Database } from '../db/index.js';
import { AppError, forbidden, unauthorized } from '../errors.js';
import { sha256 } from './crypto.js';

export interface AuthUser {
  id: number;
  name: string;
  userType: 'STAFF' | 'STUDENT' | 'PLATFORM';
  sessionId: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
  interface FastifyInstance {
    db: Database;
  }
}

/** Reads "Authorization: Bearer <token>" and attaches the signed-in user, if the session is live. */
export function registerAuth(app: FastifyInstance) {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request) => {
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) return;
    const token = header.slice(7).trim();
    if (!token) return;
    const row = await app.db
      .selectFrom('auth_sessions as s')
      .innerJoin('users as u', 'u.id', 's.user_id')
      .select(['s.id as sessionId', 'u.id as userId', 'u.name', 'u.user_type', 'u.status'])
      .where('s.token_hash', '=', sha256(token))
      .where('s.revoked_at', 'is', null)
      .where('s.expires_at', '>', sql<Date>`UTC_TIMESTAMP()`)
      .executeTakeFirst();
    if (!row || row.status !== 'ACTIVE') return;
    request.user = { id: Number(row.userId), name: row.name, userType: row.user_type, sessionId: Number(row.sessionId) };
    await app.db
      .updateTable('auth_sessions')
      .set({ last_seen_at: sql<Date>`UTC_TIMESTAMP()` })
      .where('id', '=', row.sessionId)
      .execute();
  });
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

/** Load access and require one permission. Writes are refused for suspended / cancelled organizations. */
export async function authorize(
  request: FastifyRequest,
  organizationId: number,
  instituteId: number | null,
  permission: string,
): Promise<{ user: AuthUser; access: Access }> {
  const user = requireUser(request);
  const access = await loadAccess(request.server.db, user.id, organizationId, instituteId);
  if (!access.permissions.has(permission)) throw forbidden();
  if (access.readOnly && !permission.endsWith('.view')) {
    throw new AppError(403, 'ORGANIZATION_READ_ONLY', 'This organization is suspended; changes are not allowed');
  }
  return { user, access };
}
