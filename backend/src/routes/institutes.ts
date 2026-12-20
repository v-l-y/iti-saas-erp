import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize, loadAccess, requireUser } from '../auth/context.js';
import { inTransaction, insertedId } from '../db/index.js';
import { AppError, forbidden, notFound } from '../errors.js';
import { defined, id, instParams, isoDate, mobile, orgParams, pin } from './params.js';

const fields = {
  official_name: z.string().trim().min(3).max(200),
  short_name: z.string().trim().max(60).nullish(),
  mis_code: z.string().regex(/^[A-Z0-9]{6,30}$/, 'MIS code: capital letters and digits only'),
  ownership: z.enum(['GOVT', 'PRIVATE']),
  address_line: z.string().trim().min(3).max(255),
  village_city: z.string().trim().min(2).max(150),
  block_locality: z.string().trim().max(150).nullish(),
  district_id: id,
  state_id: id,
  pin_code: pin,
  contact_number: mobile.nullish(),
  email: z.email().max(191).nullish(),
  established_year: z.number().int().min(1900).max(2100).nullish(),
  affiliation_granted_on: isoDate.nullish(),
  affiliation_valid_until: isoDate.nullish(),
};
export const createInstitute = z.object(fields);
// The MIS code identifies the institute on SIDH and cannot change; sending it (or any unknown field) is refused.
export const updateInstitute = z.object({ ...fields, status: z.enum(['ACTIVE', 'INACTIVE']) }).omit({ mis_code: true }).partial().strict();

export function instituteRoutes(app: FastifyInstance) {
  app.get('/orgs/:orgId/institutes', async (request) => {
    const { orgId } = orgParams.parse(request.params);
    // Org-wide members need institute.view; institute members see the institutes where one of their
    // roles grants institute.view.
    const user = requireUser(request);
    const access = await loadAccess(app.db, user.id, orgId, null);
    if (access.orgWide && !access.permissions.has('institute.view')) throw forbidden();
    if (!access.orgWide) {
      const visible = await app.db
        .selectFrom('memberships as m')
        .innerJoin('role_permissions as rp', 'rp.role_id', 'm.role_id')
        .innerJoin('permissions as p', 'p.id', 'rp.permission_id')
        .select('m.institute_id')
        .distinct()
        .where('m.user_id', '=', user.id)
        .where('m.organization_id', '=', orgId)
        .where('m.status', '=', 'ACTIVE')
        .where('p.code', '=', 'institute.view')
        .execute();
      access.instituteIds = visible.map((v) => Number(v.institute_id));
      if (access.instituteIds.length === 0) return { institutes: [] };
    }
    let q = app.db
      .selectFrom('institutes')
      .select(['id', 'official_name', 'short_name', 'mis_code', 'ownership', 'village_city', 'district_id', 'state_id', 'status', 'affiliation_valid_until'])
      .where('organization_id', '=', orgId)
      .orderBy('official_name');
    if (access.instituteIds) q = q.where('id', 'in', access.instituteIds);
    return { institutes: await q.execute() };
  });

  app.post('/orgs/:orgId/institutes', async (request, reply) => {
    const { orgId } = orgParams.parse(request.params);
    await authorize(request, orgId, null, 'institute.manage');
    const body = createInstitute.parse(request.body);

    const instituteId = await inTransaction(app.db, async (tx) => {
      // Plan limit, checked under a lock on the subscription row so two requests cannot both pass.
      const sub = await tx
        .selectFrom('subscriptions')
        .select(['id', 'max_institutes'])
        .where('organization_id', '=', orgId)
        .where('live_org_id', 'is not', null)
        .forUpdate()
        .executeTakeFirst();
      if (!sub) throw new AppError(403, 'NO_SUBSCRIPTION', 'This organization has no active subscription');
      if (sub.max_institutes !== null) {
        const { n } = await tx
          .selectFrom('institutes')
          .select(({ fn }) => fn.countAll<number>().as('n'))
          .where('organization_id', '=', orgId)
          .executeTakeFirstOrThrow();
        if (Number(n) >= sub.max_institutes) {
          throw new AppError(403, 'PLAN_LIMIT', `Your plan allows ${sub.max_institutes} institutes`);
        }
      }
      const newId = insertedId(await tx.insertInto('institutes').values({ ...body, organization_id: orgId }).executeTakeFirstOrThrow());
      await audit(tx, request, { organizationId: orgId, instituteId: newId, action: 'INSTITUTE_CREATED', entityType: 'institute', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ instituteId });
  });

  app.get('/orgs/:orgId/institutes/:instId', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'institute.view');
    const institute = await app.db.selectFrom('institutes').selectAll().where('id', '=', instId).where('organization_id', '=', orgId).executeTakeFirst();
    if (!institute) throw notFound('Institute');
    return { institute };
  });

  app.patch('/orgs/:orgId/institutes/:instId', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'institute.manage');
    const changes = defined(updateInstitute.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('institutes').selectAll().where('id', '=', instId).where('organization_id', '=', orgId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Institute');
      await tx.updateTable('institutes').set(changes).where('id', '=', instId).where('organization_id', '=', orgId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'INSTITUTE_UPDATED', entityType: 'institute', entityId: instId, oldData: before, newData: changes });
    });
    return { ok: true };
  });
}
