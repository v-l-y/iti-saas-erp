import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize, loadAccess, requireUser } from '../auth/context.js';
import { inTransaction, insertedId } from '../db/index.js';
import { AppError, forbidden, notFound } from '../errors.js';
import { assertCanGrant, rolePermissionCodes } from './invitations.js';
import { defined, id, orgParams } from './params.js';

const roleParams = z.object({ orgId: id, roleId: id });
const overrideParams = z.object({ orgId: id, membershipId: id });
const rolesQuery = z.object({ institute_id: id.optional() }).strict();

/** Built-in role codes cannot be reused: an organization's own role would shadow the built-in one. */
const RESERVED_CODES = new Set(['PLATFORM_ADMIN', 'ORG_ADMIN', 'ORG_VIEWER', 'PRINCIPAL', 'ACCOUNTANT', 'CLERK', 'INSTRUCTOR']);

const roleCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9_]{1,49}$/, 'Use 2–50 uppercase letters, digits and underscores, starting with a letter')
  .refine((c) => !RESERVED_CODES.has(c), 'This code belongs to a built-in role');

const permissionList = z.array(z.string().min(2).max(80)).max(100);

export const roleBody = z
  .object({
    code: roleCode,
    name: z.string().trim().min(2).max(100),
    scope: z.enum(['ORGANIZATION', 'INSTITUTE']),
    base_role_code: z.string().trim().min(2).max(50).optional(),
    permissions: permissionList.default([]),
  })
  .strict();

export const roleUpdateBody = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    permissions: permissionList.optional(),
  })
  .strict();

export const overrideBody = z
  .object({
    overrides: z.array(z.object({ permission_code: z.string().min(2).max(80), effect: z.enum(['GRANT', 'DENY']) }).strict()).max(100),
  })
  .strict();

async function permissionIds(app: FastifyInstance, codes: string[]): Promise<number[]> {
  const unique = [...new Set(codes)];
  if (unique.length === 0) return [];
  const rows = await app.db.selectFrom('permissions').select(['id', 'code']).where('code', 'in', unique).execute();
  if (rows.length !== unique.length) {
    const known = new Set(rows.map((r) => r.code));
    throw new AppError(422, 'UNKNOWN_PERMISSION', `Unknown permission(s): ${unique.filter((c) => !known.has(c)).join(', ')}`);
  }
  return rows.map((r) => Number(r.id));
}

export function roleRoutes(app: FastifyInstance) {
  /** Roles this organization can assign (built-in + its own custom roles) and the permission catalogue. */
  app.get('/orgs/:orgId/roles', async (request) => {
    const { orgId } = orgParams.parse(request.params);
    const { institute_id } = rolesQuery.parse(request.query ?? {});
    await authorize(request, orgId, institute_id ?? null, 'members.view');
    const rows = await app.db
      .selectFrom('roles as r')
      .leftJoin('role_permissions as rp', 'rp.role_id', 'r.id')
      .leftJoin('permissions as p', 'p.id', 'rp.permission_id')
      .select(['r.id', 'r.code', 'r.name', 'r.scope', 'r.organization_id', 'p.code as permission_code'])
      .where((eb) => eb.or([eb('r.organization_id', 'is', null), eb('r.organization_id', '=', orgId)]))
      .where('r.scope', '!=', 'PLATFORM')
      .orderBy('r.organization_id')
      .orderBy('r.name')
      .execute();
    const byId = new Map<number, { id: number; code: string; name: string; scope: string; custom: boolean; permissions: string[] }>();
    for (const row of rows) {
      const key = Number(row.id);
      if (!byId.has(key)) byId.set(key, { id: key, code: row.code, name: row.name, scope: row.scope, custom: row.organization_id !== null, permissions: [] });
      if (row.permission_code) byId.get(key)!.permissions.push(row.permission_code);
    }
    const permissions = await app.db.selectFrom('permissions').select(['code', 'module', 'description']).orderBy('module').orderBy('code').execute();
    return { roles: [...byId.values()].map((r) => ({ ...r, permissions: r.permissions.sort() })), permissions };
  });

  /** Create a custom role. Org-wide members.manage; only permissions the caller holds. */
  app.post('/orgs/:orgId/roles', async (request, reply) => {
    const { orgId } = orgParams.parse(request.params);
    const { access } = await authorize(request, orgId, null, 'members.manage');
    if (!access.orgWide) throw forbidden('Only organization-wide administrators can create roles');
    const body = roleBody.parse(request.body);

    let codes = body.permissions;
    if (body.base_role_code) {
      const base = await app.db
        .selectFrom('roles')
        .select(['id', 'scope'])
        .where('code', '=', body.base_role_code)
        .where((eb) => eb.or([eb('organization_id', 'is', null), eb('organization_id', '=', orgId)]))
        .where('scope', '!=', 'PLATFORM')
        .executeTakeFirst();
      if (!base) throw new AppError(422, 'UNKNOWN_ROLE', `Role ${body.base_role_code} does not exist`);
      codes = [...new Set([...codes, ...(await rolePermissionCodes(app.db, Number(base.id)))])];
    }
    const permIds = await permissionIds(app, codes);
    assertCanGrant(access.permissions, codes);

    const roleId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(
        await tx.insertInto('roles').values({ organization_id: orgId, code: body.code, name: body.name, scope: body.scope, is_system: 0 }).executeTakeFirstOrThrow(),
      );
      if (permIds.length > 0) await tx.insertInto('role_permissions').values(permIds.map((permission_id) => ({ role_id: newId, permission_id }))).execute();
      await audit(tx, request, {
        organizationId: orgId, action: 'ROLE_CREATED', entityType: 'role', entityId: newId,
        newData: { code: body.code, name: body.name, scope: body.scope, permissions: [...new Set(codes)].sort() },
      });
      return newId;
    });
    return reply.status(201).send({ roleId });
  });

  /** Rename a custom role or replace its permission list. Built-in roles cannot be changed. */
  app.patch('/orgs/:orgId/roles/:roleId', async (request) => {
    const { orgId, roleId } = roleParams.parse(request.params);
    const { access } = await authorize(request, orgId, null, 'members.manage');
    if (!access.orgWide) throw forbidden('Only organization-wide administrators can edit roles');
    const body = defined(roleUpdateBody.parse(request.body));
    if (Object.keys(body).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    const role = await app.db.selectFrom('roles').selectAll().where('id', '=', roleId).where('organization_id', '=', orgId).executeTakeFirst();
    if (!role) throw notFound('Custom role');
    const before = await rolePermissionCodes(app.db, roleId);
    let permIds: number[] | null = null;
    if (body.permissions) {
      permIds = await permissionIds(app, body.permissions);
      // Only newly added permissions need the caller to hold them; removing is always allowed.
      assertCanGrant(access.permissions, body.permissions.filter((p) => !before.includes(p)));
    }
    await inTransaction(app.db, async (tx) => {
      if (body.name) await tx.updateTable('roles').set({ name: body.name }).where('id', '=', roleId).execute();
      if (permIds) {
        await tx.deleteFrom('role_permissions').where('role_id', '=', roleId).execute();
        if (permIds.length > 0) await tx.insertInto('role_permissions').values(permIds.map((permission_id) => ({ role_id: roleId, permission_id }))).execute();
      }
      await audit(tx, request, {
        organizationId: orgId, action: 'ROLE_UPDATED', entityType: 'role', entityId: roleId,
        oldData: { name: role.name, permissions: before.sort() }, newData: body,
      });
    });
    return { ok: true };
  });

  /** Delete an unused custom role. */
  app.delete('/orgs/:orgId/roles/:roleId', async (request, reply) => {
    const { orgId, roleId } = roleParams.parse(request.params);
    const { access } = await authorize(request, orgId, null, 'members.manage');
    if (!access.orgWide) throw forbidden('Only organization-wide administrators can delete roles');
    const role = await app.db.selectFrom('roles').selectAll().where('id', '=', roleId).where('organization_id', '=', orgId).executeTakeFirst();
    if (!role) throw notFound('Custom role');
    const used = await app.db.selectFrom('memberships').select('id').where('role_id', '=', roleId).limit(1).executeTakeFirst();
    const pending = await app.db.selectFrom('invitations').select('id').where('role_id', '=', roleId).where('accepted_at', 'is', null).limit(1).executeTakeFirst();
    if (used || pending) throw new AppError(409, 'ROLE_IN_USE', 'This role has been given to a person or has a pending invitation, so it stays on record');
    await inTransaction(app.db, async (tx) => {
      await tx.deleteFrom('role_permissions').where('role_id', '=', roleId).execute();
      await tx.deleteFrom('roles').where('id', '=', roleId).execute();
      await audit(tx, request, { organizationId: orgId, action: 'ROLE_DELETED', entityType: 'role', entityId: roleId, oldData: { code: role.code, name: role.name } });
    });
    return reply.status(204).send();
  });

  /** Current per-person overrides of one membership. */
  app.get('/orgs/:orgId/members/:membershipId/permissions', async (request) => {
    const { orgId, membershipId } = overrideParams.parse(request.params);
    const user = requireUser(request);
    // First make sure the caller belongs to this organization, without assuming org-wide scope.
    await loadAccess(app.db, user.id, orgId, null);
    const membership = await app.db.selectFrom('memberships').select(['id', 'institute_id']).where('id', '=', membershipId).where('organization_id', '=', orgId).executeTakeFirst();
    if (!membership) throw notFound('Membership');
    const scopeInstituteId = membership.institute_id === null ? null : Number(membership.institute_id);
    await authorize(request, orgId, scopeInstituteId, 'members.view');
    const overrides = await app.db
      .selectFrom('membership_permission_overrides as o')
      .innerJoin('permissions as p', 'p.id', 'o.permission_id')
      .select(['p.code as permission_code', 'o.effect'])
      .where('o.membership_id', '=', membershipId)
      .orderBy('p.code')
      .execute();
    return { overrides };
  });

  /**
   * Replace the per-person overrides of a membership (GRANT adds, DENY removes; DENY wins).
   * Rules: org-wide members.manage; not on your own membership; GRANT only what you hold;
   * no overrides on organization administrators (revoke the role instead).
   */
  app.put('/orgs/:orgId/members/:membershipId/permissions', async (request) => {
    const { orgId, membershipId } = overrideParams.parse(request.params);
    const { user, access } = await authorize(request, orgId, null, 'members.manage');
    if (!access.orgWide) throw forbidden('Only organization-wide administrators can change permission overrides');
    const body = overrideBody.parse(request.body);
    const membership = await app.db
      .selectFrom('memberships as m')
      .innerJoin('roles as r', 'r.id', 'm.role_id')
      .select(['m.id', 'm.user_id', 'm.institute_id', 'm.status', 'r.code as role_code', 'r.organization_id as role_org'])
      .where('m.id', '=', membershipId)
      .where('m.organization_id', '=', orgId)
      .executeTakeFirst();
    if (!membership) throw notFound('Membership');
    if (Number(membership.user_id) === user.id) throw forbidden('You cannot change your own permissions');
    if (membership.role_code === 'ORG_ADMIN' && membership.role_org === null) {
      throw new AppError(422, 'ADMIN_OVERRIDE', 'Organization administrators hold every permission; revoke the role instead');
    }
    const seen = new Set<string>();
    for (const o of body.overrides) {
      if (seen.has(o.permission_code)) throw new AppError(422, 'DUPLICATE_OVERRIDE', `Permission ${o.permission_code} is listed twice`);
      seen.add(o.permission_code);
    }
    const ids = await permissionIds(app, [...seen]);
    const idByCode = new Map((await app.db.selectFrom('permissions').select(['id', 'code']).where('id', 'in', ids.length ? ids : [0]).execute()).map((p) => [p.code, Number(p.id)]));
    assertCanGrant(access.permissions, body.overrides.filter((o) => o.effect === 'GRANT').map((o) => o.permission_code));

    await inTransaction(app.db, async (tx) => {
      const before = await tx
        .selectFrom('membership_permission_overrides as o')
        .innerJoin('permissions as p', 'p.id', 'o.permission_id')
        .select(['p.code', 'o.effect'])
        .where('o.membership_id', '=', membershipId)
        .execute();
      await tx.deleteFrom('membership_permission_overrides').where('membership_id', '=', membershipId).execute();
      if (body.overrides.length > 0) {
        await tx
          .insertInto('membership_permission_overrides')
          .values(body.overrides.map((o) => ({ membership_id: membershipId, permission_id: idByCode.get(o.permission_code)!, effect: o.effect, granted_by: user.id })))
          .execute();
      }
      await audit(tx, request, {
        organizationId: orgId, instituteId: membership.institute_id === null ? null : Number(membership.institute_id),
        action: 'MEMBERSHIP_PERMISSIONS_UPDATED', entityType: 'membership', entityId: membershipId,
        oldData: before, newData: body.overrides,
      });
    });
    return { ok: true };
  });
}
