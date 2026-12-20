import { sql } from 'kysely';
import { insertedId } from '../db/index.js';
import { AppError } from '../errors.js';
import { newToken } from '../auth/crypto.js';
/**
 * Create an invitation and queue its message. The plain token goes only into the outbox message
 * (and, outside production, back to the caller so the flow can be tested without a mail server).
 */
export async function createInvitation(db, config, input) {
    const { token, hash } = newToken();
    const invitationId = insertedId(await db
        .insertInto('invitations')
        .values({
        organization_id: input.organizationId,
        institute_id: input.instituteId,
        email: input.email,
        mobile: input.mobile,
        role_id: input.roleId,
        token_hash: hash,
        expires_at: sql `UTC_TIMESTAMP() + INTERVAL ${config.INVITATION_TTL_HOURS} HOUR`,
        invited_by: input.invitedBy,
    })
        .executeTakeFirstOrThrow());
    await db
        .insertInto('notification_outbox')
        .values({
        organization_id: input.organizationId,
        institute_id: input.instituteId,
        channel: input.email ? 'EMAIL' : 'SMS',
        recipient: (input.email ?? input.mobile),
        template_code: 'STAFF_INVITATION',
        payload: JSON.stringify({ invitationId, token }),
        send_after: sql `UTC_TIMESTAMP()`,
    })
        .execute();
    return { invitationId, token: config.NODE_ENV === 'production' ? undefined : token };
}
/** A role usable in this organization: a built-in role or one of the organization's own. */
export async function findRole(db, organizationId, roleCode) {
    const role = await db
        .selectFrom('roles')
        .select(['id', 'code', 'scope'])
        .where('code', '=', roleCode)
        .where((eb) => eb.or([eb('organization_id', 'is', null), eb('organization_id', '=', organizationId)]))
        .orderBy(sql `organization_id IS NULL`) // the organization's own role wins over a built-in one
        .executeTakeFirst();
    if (!role || role.scope === 'PLATFORM')
        throw new AppError(422, 'UNKNOWN_ROLE', `Role ${roleCode} does not exist`);
    return { id: Number(role.id), code: role.code, scope: role.scope };
}
//# sourceMappingURL=invitations.js.map