import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize, requirePlatformAdmin } from '../auth/context.js';
import type { Config } from '../config.js';
import { inTransaction, insertedId } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { createInvitation, findRole } from './invitations.js';
import { defined, id, mobile, orgParams, pin } from './params.js';

const orgFields = {
  legal_name: z.string().trim().min(2).max(200),
  display_name: z.string().trim().min(2).max(200),
  org_type: z.enum(['SOCIETY', 'TRUST', 'COMPANY', 'INDIVIDUAL', 'GOVERNMENT']),
  registration_no: z.string().trim().max(100).nullish(),
  pan: z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Invalid PAN').nullish(),
  gstin: z.string().regex(/^[0-9]{2}[A-Z0-9]{13}$/, 'Invalid GSTIN').nullish(),
  address_line: z.string().trim().max(255).nullish(),
  state_id: id.nullish(),
  district_id: id.nullish(),
  pin_code: pin.nullish(),
  contact_name: z.string().trim().max(150).nullish(),
  contact_mobile: mobile.nullish(),
  contact_email: z.email().max(191).nullish(),
};

export const createOrg = z.object({
  code: z.string().regex(/^[a-z0-9-]{2,40}$/, 'Lowercase letters, digits and hyphens only'),
  ...orgFields,
  plan_code: z.string().min(1).max(40),
  admin: z.object({ email: z.email().max(191).nullish(), mobile: mobile.nullish() }).refine((a) => a.email || a.mobile, 'Email or mobile required'),
});

export const updateOrg = z.object(orgFields).partial().strict();

const PERIOD_MONTHS = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 } as const;

export function organizationRoutes(app: FastifyInstance, config: Config) {
  /** Platform: onboard a new customer with a subscription (trial if the plan has trial days) and invite its first administrator. */
  app.post('/platform/organizations', async (request, reply) => {
    const admin = requirePlatformAdmin(request);
    const body = createOrg.parse(request.body);
    const plan = await app.db.selectFrom('plans').selectAll().where('code', '=', body.plan_code).where('status', '=', 'ACTIVE').executeTakeFirst();
    if (!plan) throw new AppError(422, 'UNKNOWN_PLAN', `Plan ${body.plan_code} does not exist`);

    const result = await inTransaction(app.db, async (tx) => {
      const { plan_code: _p, admin: adminContact, ...org } = body;
      const orgId = insertedId(
        await tx
          .insertInto('organizations')
          .values({ ...org, status: plan.trial_days > 0 ? 'TRIAL' : 'ACTIVE' })
          .executeTakeFirstOrThrow(),
      );
      const trial = plan.trial_days > 0;
      await tx
        .insertInto('subscriptions')
        .values({
          organization_id: orgId,
          plan_id: plan.id,
          status: trial ? 'TRIALING' : 'ACTIVE',
          price: plan.price,
          billing_cycle: plan.billing_cycle,
          max_institutes: plan.max_institutes,
          max_students: plan.max_students,
          trial_ends_at: trial ? sql<Date>`UTC_TIMESTAMP() + INTERVAL ${plan.trial_days} DAY` : null,
          current_period_start: sql<string>`UTC_DATE()`,
          current_period_end: trial
            ? sql<string>`UTC_DATE() + INTERVAL ${plan.trial_days} DAY`
            : sql<string>`UTC_DATE() + INTERVAL ${PERIOD_MONTHS[plan.billing_cycle]} MONTH - INTERVAL 1 DAY`,
        })
        .execute();
      const role = await findRole(tx, orgId, 'ORG_ADMIN');
      const invite = await createInvitation(tx, config, {
        organizationId: orgId,
        instituteId: null,
        email: adminContact.email?.toLowerCase() ?? null,
        mobile: adminContact.mobile ?? null,
        roleId: role.id,
        invitedBy: admin.id,
      });
      await audit(tx, request, { organizationId: orgId, action: 'ORGANIZATION_CREATED', entityType: 'organization', entityId: orgId, newData: org });
      return { organizationId: orgId, invitation: invite };
    });
    return reply.status(201).send(result);
  });

  app.get('/platform/organizations', async (request) => {
    requirePlatformAdmin(request);
    const rows = await app.db
      .selectFrom('organizations as o')
      .leftJoin('subscriptions as s', (j) => j.onRef('s.organization_id', '=', 'o.id').on('s.live_org_id', 'is not', null))
      .leftJoin('plans as p', 'p.id', 's.plan_id')
      .select(['o.id', 'o.code', 'o.display_name', 'o.status', 'o.created_at', 'p.code as plan_code', 's.status as subscription_status', 's.current_period_end'])
      .orderBy('o.created_at', 'desc')
      .execute();
    return { organizations: rows };
  });

  /** Platform: plans a new customer can be onboarded on (used to fill the onboarding form). */
  app.get('/platform/plans', async (request) => {
    requirePlatformAdmin(request);
    const plans = await app.db
      .selectFrom('plans')
      .select(['code', 'name', 'billing_cycle', 'price', 'currency', 'max_institutes', 'max_students', 'max_users', 'trial_days'])
      .where('status', '=', 'ACTIVE')
      .orderBy('price')
      .orderBy('code')
      .execute();
    return { plans };
  });

  app.get('/orgs/:orgId', async (request) => {
    const { orgId } = orgParams.parse(request.params);
    await authorize(request, orgId, null, 'org.view');
    const org = await app.db.selectFrom('organizations').selectAll().where('id', '=', orgId).executeTakeFirst();
    if (!org) throw notFound('Organization');
    const subscription = await app.db
      .selectFrom('subscriptions as s')
      .innerJoin('plans as p', 'p.id', 's.plan_id')
      .select(['s.status', 's.billing_cycle', 's.max_institutes', 's.max_students', 's.trial_ends_at', 's.current_period_start', 's.current_period_end', 'p.code as plan_code', 'p.name as plan_name'])
      .where('s.organization_id', '=', orgId)
      .where('s.live_org_id', 'is not', null)
      .executeTakeFirst();
    return { organization: org, subscription: subscription ?? null };
  });

  app.patch('/orgs/:orgId', async (request) => {
    const { orgId } = orgParams.parse(request.params);
    await authorize(request, orgId, null, 'org.manage');
    const changes = defined(updateOrg.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    const before = await app.db.selectFrom('organizations').selectAll().where('id', '=', orgId).executeTakeFirstOrThrow();
    await inTransaction(app.db, async (tx) => {
      await tx.updateTable('organizations').set(changes).where('id', '=', orgId).execute();
      await audit(tx, request, { organizationId: orgId, action: 'ORGANIZATION_UPDATED', entityType: 'organization', entityId: orgId, oldData: before, newData: changes });
    });
    return { ok: true };
  });
}
