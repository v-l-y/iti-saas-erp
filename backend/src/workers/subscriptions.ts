import { sql } from 'kysely';
import type { Config } from '../config.js';
import { indianDate } from '../dates.js';
import { inTransaction, type Database } from '../db/index.js';
import { issueInvoice, usageOf } from '../services/billing.js';

export interface SubscriptionLifecycleResult {
  trialsExpired: number;
  markedPastDue: number;
  expired: number;
  remindersQueued: number;
  invoicesIssued: number;
  usageSnapshots: number;
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(date: string, days: number): Date {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000);
}

async function subscriptionRecipient(db: Database, organizationId: number): Promise<{ email: string | null; mobile: string | null }> {
  const org = await db.selectFrom('organizations').select(['contact_email', 'contact_mobile']).where('id', '=', organizationId).executeTakeFirst();
  const admin = await db
    .selectFrom('memberships as m')
    .innerJoin('roles as r', 'r.id', 'm.role_id')
    .innerJoin('users as u', 'u.id', 'm.user_id')
    .select(['u.email', 'u.mobile'])
    .where('m.organization_id', '=', organizationId)
    .where('m.status', '=', 'ACTIVE')
    .where('r.code', '=', 'ORG_ADMIN')
    .where('u.status', '=', 'ACTIVE')
    .orderBy('m.id')
    .executeTakeFirst();
  return {
    email: org?.contact_email ?? admin?.email ?? null,
    mobile: org?.contact_mobile ?? admin?.mobile ?? null,
  };
}

async function auditLifecycle(db: Database, organizationId: number, subscriptionId: number, from: string, to: string): Promise<void> {
  await db
    .insertInto('audit_logs')
    .values({
      organization_id: organizationId,
      action: 'SUBSCRIPTION_STATUS_CHANGED',
      entity_type: 'subscription',
      entity_id: subscriptionId,
      outcome: 'SUCCESS',
      old_data: JSON.stringify({ status: from }),
      new_data: JSON.stringify({ status: to, source: 'worker' }),
      request_id: 'worker',
    })
    .execute();
}

/**
 * Bring subscription status in line with calendar dates and queue renewal reminders.
 *
 * - TRIALING whose trial_ends_at has passed -> EXPIRED
 * - ACTIVE whose current_period_end has passed -> PAST_DUE
 * - PAST_DUE more than SUBSCRIPTION_GRACE_DAYS past current_period_end -> EXPIRED
 *
 * Authorization checks the same dates itself (trial end, or period end plus the grace days); this job
 * makes the stored status (shown in platform screens and `/orgs/:orgId`) match.
 */
export async function runSubscriptionLifecycle(db: Database, config: Config): Promise<SubscriptionLifecycleResult> {
  const result: SubscriptionLifecycleResult = { trialsExpired: 0, markedPastDue: 0, expired: 0, remindersQueued: 0, invoicesIssued: 0, usageSnapshots: 0 };

  await inTransaction(db, async (tx) => {
    const trials = await tx
      .selectFrom('subscriptions')
      .select(['id', 'organization_id', 'status'])
      .where('status', '=', 'TRIALING')
      .where('trial_ends_at', '<=', sql<Date>`UTC_TIMESTAMP()`)
      .forUpdate()
      .execute();
    for (const row of trials) {
      await tx.updateTable('subscriptions').set({ status: 'EXPIRED' }).where('id', '=', row.id).execute();
      await auditLifecycle(tx, Number(row.organization_id), Number(row.id), row.status, 'EXPIRED');
      result.trialsExpired += 1;
    }

    const active = await tx
      .selectFrom('subscriptions')
      .select(['id', 'organization_id', 'status', 'current_period_end'])
      .where('status', '=', 'ACTIVE')
      .where('current_period_end', '<', sql<string>`UTC_DATE()`)
      .forUpdate()
      .execute();
    for (const row of active) {
      await tx.updateTable('subscriptions').set({ status: 'PAST_DUE' }).where('id', '=', row.id).execute();
      await auditLifecycle(tx, Number(row.organization_id), Number(row.id), row.status, 'PAST_DUE');
      result.markedPastDue += 1;
    }

    const today = isoDate(new Date());
    const pastDue = await tx
      .selectFrom('subscriptions')
      .select(['id', 'organization_id', 'status', 'current_period_end'])
      .where('status', '=', 'PAST_DUE')
      .forUpdate()
      .execute();
    for (const row of pastDue) {
      const graceEnd = addDays(row.current_period_end, config.SUBSCRIPTION_GRACE_DAYS);
      if (isoDate(graceEnd) < today) {
        await tx.updateTable('subscriptions').set({ status: 'EXPIRED' }).where('id', '=', row.id).execute();
        await auditLifecycle(tx, Number(row.organization_id), Number(row.id), row.status, 'EXPIRED');
        result.expired += 1;
      }
    }
  });

  // Renewal reminders: once per organization, period and template.
  const today = isoDate(new Date());
  const upcoming = await db
    .selectFrom('subscriptions as s')
    .innerJoin('plans as p', 'p.id', 's.plan_id')
    .select(['s.id', 's.organization_id', 's.current_period_end', 'p.code as plan_code', 'p.price'])
    .where('s.status', 'in', ['ACTIVE', 'PAST_DUE'])
    .where('s.auto_renew', '=', 1)
    .where('s.current_period_end', '>=', sql<string>`UTC_DATE()`)
    .where('s.current_period_end', '<=', sql<string>`UTC_DATE() + INTERVAL ${config.RENEWAL_REMINDER_DAYS} DAY`)
    .execute();

  if (config.BILLING_AUTO_INVOICE === 'true' && config.PLATFORM_LEGAL_NAME) {
    for (const row of upcoming.filter((r) => Number(r.price) > 0)) {
      const orgId = Number(row.organization_id);
      const issued = await inTransaction(db, async (tx) => {
        // Once per period: an invoice the platform team cancelled is not issued again.
        const known = await tx.selectFrom('subscription_invoices').select('id').where('organization_id', '=', orgId).where((eb) => eb.or([eb('period_start', '>', row.current_period_end), eb('status', '=', 'ISSUED')])).executeTakeFirst();
        if (known) return false;
        const invoice = await issueInvoice(tx, config, orgId);
        await tx.insertInto('audit_logs').values({ organization_id: orgId, action: 'INVOICE_ISSUED', entity_type: 'subscription_invoice', entity_id: invoice.invoiceId, outcome: 'SUCCESS', new_data: JSON.stringify({ ...invoice, source: 'worker' }), request_id: 'worker' }).execute();
        return true;
      });
      if (issued) result.invoicesIssued += 1;
    }
  }

  for (const row of upcoming) {
    const existing = await db
      .selectFrom('notification_outbox')
      .select('id')
      .where('organization_id', '=', row.organization_id)
      .where('template_code', '=', 'SUBSCRIPTION_RENEWAL')
      .where(sql<boolean>`JSON_UNQUOTE(JSON_EXTRACT(payload, '$.period_end')) = ${row.current_period_end}`)
      .executeTakeFirst();
    if (existing) continue;
    const recipient = await subscriptionRecipient(db, Number(row.organization_id));
    const channel = recipient.email ? 'EMAIL' : recipient.mobile ? 'SMS' : null;
    const to = recipient.email ?? recipient.mobile;
    if (!channel || !to) continue;
    const daysLeft = daysBetween(today, row.current_period_end);
    await db
      .insertInto('notification_outbox')
      .values({
        organization_id: row.organization_id,
        institute_id: null,
        channel,
        recipient: to,
        template_code: 'SUBSCRIPTION_RENEWAL',
        payload: JSON.stringify({ subscriptionId: Number(row.id), plan_code: row.plan_code, period_end: row.current_period_end, days_left: daysLeft }),
        send_after: sql<Date>`UTC_TIMESTAMP()`,
      })
      .execute();
    result.remindersQueued += 1;
  }

  // One usage figure per organization and Indian calendar day, for limits and reports.
  const day = indianDate();
  const missing = await db.selectFrom('organizations as o').select('o.id').where('o.status', '!=', 'CANCELLED')
    .where((eb) => eb.not(eb.exists(eb.selectFrom('organization_usage_snapshots as u').select('u.organization_id').whereRef('u.organization_id', '=', 'o.id').where('u.snapshot_date', '=', day)))).execute();
  for (const org of missing) {
    await db.insertInto('organization_usage_snapshots').ignore().values({ organization_id: org.id, snapshot_date: day, ...(await usageOf(db, Number(org.id))) }).execute();
    result.usageSnapshots += 1;
  }

  return result;
}
