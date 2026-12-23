import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize, requirePlatformAdmin } from '../auth/context.js';
import type { Config } from '../config.js';
import { inTransaction, insertedId } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { createInvitation, findRole } from './invitations.js';
import { indianDate } from '../dates.js';
import { defined, id, isoDate, mobile, orgParams, pin } from './params.js';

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

export const renewSubscriptionBody = z.object({
  /** Leave out to keep the current plan. */
  plan_code: z.string().min(1).max(40).optional(),
  /** The end date shown to the caller; a second click or another admin's renewal then changes nothing. */
  expected_period_end: isoDate,
  payment_reference: z.string().trim().min(2).max(100).nullish(),
}).strict();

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

  /**
   * Platform: start or extend the paid period. A paid period continues from its last day (the grace days
   * were used, so they count); after a trial or an ended subscription the new period starts today.
   */
  app.post('/platform/organizations/:orgId/subscription/renew', async (request) => {
    requirePlatformAdmin(request);
    const { orgId } = orgParams.parse(request.params);
    const body = renewSubscriptionBody.parse(request.body);
    const subscription = await inTransaction(app.db, async (tx) => {
      const org = await tx.selectFrom('organizations').select(['id', 'status']).where('id', '=', orgId).forUpdate().executeTakeFirst();
      if (!org) throw notFound('Organization');
      if (org.status === 'CANCELLED') throw new AppError(422, 'INVALID_STATUS', 'A cancelled organization cannot be renewed', { status: org.status });
      const before = await tx.selectFrom('subscriptions').selectAll().where('organization_id', '=', orgId).orderBy('id', 'desc').limit(1).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Subscription');
      if (before.current_period_end !== body.expected_period_end) {
        throw new AppError(409, 'SUBSCRIPTION_CHANGED', 'This subscription was changed meanwhile; reload the page', { current_period_end: before.current_period_end });
      }
      let planQuery = tx.selectFrom('plans').selectAll();
      planQuery = body.plan_code ? planQuery.where('code', '=', body.plan_code).where('status', '=', 'ACTIVE') : planQuery.where('id', '=', before.plan_id);
      const plan = await planQuery.executeTakeFirst();
      if (!plan) throw new AppError(422, 'UNKNOWN_PLAN', `Plan ${body.plan_code} does not exist`);

      const today = indianDate();
      const paidPeriod = before.status === 'ACTIVE' || before.status === 'PAST_DUE';
      const { next, end } = (await sql<{ next: string; end: string }>`
        SELECT DATE_FORMAT(s.next, '%Y-%m-%d') AS next, DATE_FORMAT(s.next + INTERVAL ${PERIOD_MONTHS[plan.billing_cycle]} MONTH - INTERVAL 1 DAY, '%Y-%m-%d') AS end
        FROM (SELECT ${paidPeriod ? sql`DATE(${before.current_period_end}) + INTERVAL 1 DAY` : sql`DATE(${today})`} AS next) s`.execute(tx)).rows[0]!;
      const values = {
        plan_id: plan.id, status: 'ACTIVE' as const, price: plan.price, billing_cycle: plan.billing_cycle,
        max_institutes: plan.max_institutes, max_students: plan.max_students, trial_ends_at: null,
        // Renewed before its end, the running period simply becomes longer.
        current_period_start: next > today ? before.current_period_start : next,
        current_period_end: end,
      };
      const live = before.live_org_id !== null;
      let subscriptionId = Number(before.id);
      if (live) await tx.updateTable('subscriptions').set(values).where('id', '=', before.id).execute();
      else subscriptionId = insertedId(await tx.insertInto('subscriptions').values({ ...values, organization_id: orgId }).executeTakeFirstOrThrow());
      // A suspension has its own reason, so renewing does not lift it.
      if (org.status === 'TRIAL') await tx.updateTable('organizations').set({ status: 'ACTIVE' }).where('id', '=', orgId).execute();
      await audit(tx, request, {
        organizationId: orgId, action: 'SUBSCRIPTION_RENEWED', entityType: 'subscription', entityId: subscriptionId,
        oldData: { id: Number(before.id), status: before.status, plan_id: before.plan_id, current_period_end: before.current_period_end },
        newData: { plan_code: plan.code, price: plan.price, current_period_start: values.current_period_start, current_period_end: end, payment_reference: body.payment_reference ?? null },
      });
      return { subscriptionId, plan_code: plan.code, status: values.status, current_period_start: values.current_period_start, current_period_end: end };
    });
    return { ok: true, subscription };
  });

  app.get('/platform/organizations', async (request) => {
    requirePlatformAdmin(request);
    const orgs = await app.db
      .selectFrom('organizations as o')
      .select(['o.id', 'o.code', 'o.display_name', 'o.status', 'o.created_at'])
      .orderBy('o.created_at', 'desc')
      .execute();
    const subs = await app.db
      .selectFrom('subscriptions as s')
      .innerJoin('plans as p', 'p.id', 's.plan_id')
      .select(['s.organization_id', 's.status as subscription_status', 's.current_period_end', 's.live_org_id', 'p.code as plan_code'])
      .orderBy('s.id', 'desc')
      .execute();
    const latest = new Map<number, (typeof subs)[number]>();
    for (const sub of subs) {
      if (!latest.has(Number(sub.organization_id))) latest.set(Number(sub.organization_id), sub);
    }
    return {
      organizations: orgs.map((o) => {
        const sub = latest.get(Number(o.id));
        return {
          ...o,
          plan_code: sub?.plan_code ?? null,
          subscription_status: sub?.subscription_status ?? null,
          current_period_end: sub?.current_period_end ?? null,
          subscription_live: sub?.live_org_id !== null && sub?.live_org_id !== undefined,
        };
      }),
    };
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
    // Prefer the live subscription; otherwise show the most recent one so an EXPIRED or CANCELLED
    // subscription is visible instead of disappearing.
    let subscription = await app.db
      .selectFrom('subscriptions as s')
      .innerJoin('plans as p', 'p.id', 's.plan_id')
      .select(['s.id', 's.status', 's.billing_cycle', 's.max_institutes', 's.max_students', 's.trial_ends_at', 's.current_period_start', 's.current_period_end', 'p.code as plan_code', 'p.name as plan_name'])
      .where('s.organization_id', '=', orgId)
      .where('s.live_org_id', 'is not', null)
      .executeTakeFirst();
    if (!subscription) {
      subscription = await app.db
        .selectFrom('subscriptions as s')
        .innerJoin('plans as p', 'p.id', 's.plan_id')
        .select(['s.id', 's.status', 's.billing_cycle', 's.max_institutes', 's.max_students', 's.trial_ends_at', 's.current_period_start', 's.current_period_end', 'p.code as plan_code', 'p.name as plan_name'])
        .where('s.organization_id', '=', orgId)
        .orderBy('s.id', 'desc')
        .executeTakeFirst();
    }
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
