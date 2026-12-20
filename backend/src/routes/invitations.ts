
import { sql } from 'kysely';
import type { Config } from '../config.js';
import { insertedId, type Database, type Tx } from '../db/index.js';
import { AppError } from '../errors.js';
import { newToken } from '../auth/crypto.js';

export interface InviteInput {
  organizationId: number;
  instituteId: number | null;
  email: string | null;
  mobile: string | null;
  roleId: number;
  invitedBy: number;
}

/**
 * Create an invitation and queue its message. The plain token goes only into the outbox message
 * (and, outside production, back to the caller so the flow can be tested without a mail server).
 */
export async function createInvitation(db: Database | Tx, config: Config, input: InviteInput) {
  const { token, hash } = newToken();
  const invitationId = insertedId(
    await db
      .insertInto('invitations')
      .values({
        organization_id: input.organizationId,
        institute_id: input.instituteId,
        email: input.email,
        mobile: input.mobile,
        role_id: input.roleId,
        token_hash: hash,
        expires_at: sql<Date>`UTC_TIMESTAMP() + INTERVAL ${config.INVITATION_TTL_HOURS} HOUR`,
        invited_by: input.invitedBy,
      })
      .executeTakeFirstOrThrow(),
  );
  await db
    .insertInto('notification_outbox')
    .values({
      organization_id: input.organizationId,
      institute_id: input.instituteId,
      channel: input.email ? 'EMAIL' : 'SMS',
      recipient: (input.email ?? input.mobile)!,
      template_code: 'STAFF_INVITATION',
      payload: JSON.stringify({ invitationId, token }),
      send_after: sql<Date>`UTC_TIMESTAMP()`,
    })
    .execute();
  return { invitationId, token: config.NODE_ENV === 'production' ? undefined : token };
}

/** A role usable in this organization: a built-in role or one of the organization's own. */
export async function findRole(db: Database | Tx, organizationId: number, roleCode: string) {
  const role = await db
    .selectFrom('roles')
    .select(['id', 'code', 'scope'])
    .where('code', '=', roleCode)
    .where((eb) => eb.or([eb('organization_id', 'is', null), eb('organization_id', '=', organizationId)]))
    .orderBy(sql`organization_id IS NULL`) // the organization's own role wins over a built-in one
    .executeTakeFirst();
  if (!role || role.scope === 'PLATFORM') throw new AppError(422, 'UNKNOWN_ROLE', `Role ${roleCode} does not exist`);
  return { id: Number(role.id), code: role.code, scope: role.scope };
}

/** Permission codes a role grants. */
export async function rolePermissionCodes(db: Database | Tx, roleId: number): Promise<string[]> {
  const rows = await db
    .selectFrom('role_permissions as rp')
    .innerJoin('permissions as p', 'p.id', 'rp.permission_id')
    .select('p.code')
    .where('rp.role_id', '=', roleId)
    .execute();
  return rows.map((r) => r.code);
}

/**
 * Nobody may hand out a permission they do not hold themselves (through a role, a custom role
 * definition or a per-person GRANT). This stops "members.manage" from becoming "everything".
 */
export function assertCanGrant(held: Set<string>, wanted: Iterable<string>): void {
  const missing = [...new Set(wanted)].filter((p) => !held.has(p));
  if (missing.length > 0) {
    throw new AppError(403, 'CANNOT_GRANT', `You cannot grant permissions you do not hold: ${missing.sort().join(', ')}`);
  }
}

