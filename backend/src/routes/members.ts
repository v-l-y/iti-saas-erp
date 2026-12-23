import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize, loadAccess, requireUser, type Access } from '../auth/context.js';
import type { Config } from '../config.js';
import { inTransaction } from '../db/index.js';
import { assertUserLimit } from '../services/billing.js';
import { AppError, forbidden, notFound } from '../errors.js';
import { createInvitation, findRole, assertCanGrant, rolePermissionCodes } from './invitations.js';
import { id, mobile, orgParams } from './params.js';

export const inviteBody = z
  .object({
    email: z.email().max(191).nullish(),
    mobile: mobile.nullish(),
    role_code: z.string().min(2).max(50),
    institute_id: id.nullish(),
  })
  .refine((b) => b.email || b.mobile, 'Email or mobile required');

const membershipParams = z.object({ orgId: id, membershipId: id });
const membersQuery = z.object({ institute_id: id.optional() });

export function memberRoutes(app: FastifyInstance, config: Config) {
  /** Members visible to the caller: all of them for org-wide admins, otherwise those of their institutes. */
  app.get('/orgs/:orgId/members', async (request) => {
    const { orgId } = orgParams.parse(request.params);
    const instituteId = membersQuery.parse(request.query ?? {}).institute_id ?? null;
    const user = requireUser(request);
    let access: Access;
    let visibleInstituteIds: number[] | null = null;
    if (instituteId !== null) {
      ({ access } = await authorize(request, orgId, instituteId, 'members.view'));
    } else {
      const base = await loadAccess(app.db, user.id, orgId, null);
      if (base.orgWide) {
        ({ access } = await authorize(request, orgId, null, 'members.view'));
      } else {
        // Institute-level staff may list members of every institute where their effective
        // permissions (role + GRANT, minus DENY) include members.view.
        visibleInstituteIds = [];
        for (const id of base.instituteIds ?? []) {
          const instituteAccess = await loadAccess(app.db, user.id, orgId, id);
          if (instituteAccess.permissions.has('members.view')) visibleInstituteIds.push(id);
        }
        if (visibleInstituteIds.length === 0) {
          const deniedInstituteId = base.instituteIds?.[0];
          if (deniedInstituteId !== undefined) await authorize(request, orgId, deniedInstituteId, 'members.view');
          throw forbidden();
        }
        access = base;
      }
    }
    let q = app.db
      .selectFrom('memberships as m')
      .innerJoin('users as u', 'u.id', 'm.user_id')
      .innerJoin('roles as r', 'r.id', 'm.role_id')
      .leftJoin('institutes as i', 'i.id', 'm.institute_id')
      .select(['m.id', 'm.status', 'm.created_at', 'u.id as user_id', 'u.name', 'u.email', 'u.mobile', 'r.code as role_code', 'r.name as role_name', 'i.id as institute_id', 'i.official_name as institute_name'])
      .where('m.organization_id', '=', orgId)
      .orderBy('u.name');
    if (instituteId !== null) q = q.where('m.institute_id', '=', instituteId);
    else if (!access.orgWide) q = q.where('m.institute_id', 'in', visibleInstituteIds!);
    return { members: await q.execute() };
  });

  /**
   * Invite staff. Organization-wide roles need org-wide members.manage; institute roles need
   * members.manage in that institute. Nobody can grant a role broader than their own scope, or a
   * role with permissions they do not hold themselves (matters for custom roles).
   */
  app.post('/orgs/:orgId/invitations', async (request, reply) => {
    const { orgId } = orgParams.parse(request.params);
    const body = inviteBody.parse(request.body);
    const role = await findRole(app.db, orgId, body.role_code);
    const instituteId = body.institute_id ?? null;
    if (role.scope === 'ORGANIZATION' && instituteId !== null) throw new AppError(422, 'ROLE_SCOPE', `${role.code} is an organization-wide role; do not give an institute`);
    if (role.scope === 'INSTITUTE' && instituteId === null) throw new AppError(422, 'ROLE_SCOPE', `${role.code} is an institute role; choose the institute`);
    const { user, access } = await authorize(request, orgId, instituteId, 'members.manage');
    assertCanGrant(access.permissions, await rolePermissionCodes(app.db, role.id));

    const result = await inTransaction(app.db, async (tx) => {
      await assertUserLimit(tx, orgId, { email: body.email?.toLowerCase() ?? null, mobile: body.mobile ?? null });
      const invite = await createInvitation(tx, config, {
        organizationId: orgId,
        instituteId,
        email: body.email?.toLowerCase() ?? null,
        mobile: body.mobile ?? null,
        roleId: role.id,
        invitedBy: user.id,
      });
      await audit(tx, request, { organizationId: orgId, instituteId, action: 'STAFF_INVITED', entityType: 'invitation', entityId: invite.invitationId, newData: { email: body.email, mobile: body.mobile, role: role.code } });
      return invite;
    });
    return reply.status(201).send(result);
  });

  /**
   * Revoke a membership. The caller needs members.manage at the membership's scope, cannot revoke
   * their own membership, and cannot remove the organization's last active ORG_ADMIN. Pending
   * invitations for the same person, role and scope are expired so they cannot undo the revocation.
   */
  app.post('/orgs/:orgId/members/:membershipId/revoke', async (request) => {
    const { orgId, membershipId } = membershipParams.parse(request.params);
    const m = await app.db.selectFrom('memberships').selectAll().where('id', '=', membershipId).where('organization_id', '=', orgId).executeTakeFirst();
    if (!m) throw notFound('Membership');
    const { user } = await authorize(request, orgId, m.institute_id === null ? null : Number(m.institute_id), 'members.manage');
    if (Number(m.user_id) === user.id) throw forbidden('You cannot revoke your own role');
    if (m.status === 'REVOKED') return { ok: true };
    await inTransaction(app.db, async (tx) => {
      const role = await tx.selectFrom('roles').select('code').where('id', '=', m.role_id).executeTakeFirstOrThrow();
      if (role.code === 'ORG_ADMIN' && m.institute_id === null && m.status === 'ACTIVE') {
        const admins = await tx
          .selectFrom('memberships')
          .select('id')
          .where('organization_id', '=', orgId)
          .where('role_id', '=', m.role_id)
          .where('status', '=', 'ACTIVE')
          .where('institute_id', 'is', null)
          .forUpdate()
          .execute();
        if (admins.length <= 1) throw new AppError(409, 'LAST_ADMIN', 'The organization must keep at least one active administrator');
      }
      await tx.updateTable('memberships').set({ status: 'REVOKED', revoked_by: user.id, revoked_at: sql<Date>`UTC_TIMESTAMP()` }).where('id', '=', membershipId).execute();
      const person = await tx.selectFrom('users').select(['email', 'mobile']).where('id', '=', m.user_id).executeTakeFirstOrThrow();
      await tx
        .updateTable('invitations')
        .set({ expires_at: sql<Date>`UTC_TIMESTAMP()` })
        .where('organization_id', '=', orgId)
        .where('role_id', '=', m.role_id)
        .where('accepted_at', 'is', null)
        .where(m.institute_id === null ? sql<boolean>`institute_id IS NULL` : sql<boolean>`institute_id = ${m.institute_id}`)
        .where((eb) => {
          const ors = [];
          if (person.email) ors.push(eb('email', '=', person.email));
          if (person.mobile) ors.push(eb('mobile', '=', person.mobile));
          return eb.or(ors);
        })
        .execute();
      await audit(tx, request, { organizationId: orgId, instituteId: m.institute_id === null ? null : Number(m.institute_id), action: 'MEMBERSHIP_REVOKED', entityType: 'membership', entityId: membershipId });
    });
    return { ok: true };
  });
}
