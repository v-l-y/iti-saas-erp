import { sql } from 'kysely';
import type { Config } from '../config.js';
import { indianDate } from '../dates.js';
import { insertedId, type Database, type Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { centsToMoney, moneyToCents } from './fees.js';
import { financialYear } from './sequences.js';

export const PERIOD_MONTHS = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 } as const;

/** Module switches of a plan (`plan_features`): a module that is switched off stays readable, but takes no changes. */
export const MODULE_FEATURES: Record<string, string> = { fees: 'FEES', training: 'TRAINING', exam: 'EXAM', compliance: 'COMPLIANCE' };

/** The newest subscription, locked, with the check that the caller saw its present end date. */
export async function lockSubscription(tx: Tx, orgId: number, expectedPeriodEnd?: string) {
  const org = await tx.selectFrom('organizations').selectAll().where('id', '=', orgId).forUpdate().executeTakeFirst();
  if (!org) throw notFound('Organization');
  if (org.status === 'CANCELLED') throw new AppError(422, 'INVALID_STATUS', 'A cancelled organization cannot be renewed', { status: org.status });
  const subscription = await tx.selectFrom('subscriptions').selectAll().where('organization_id', '=', orgId).orderBy('id', 'desc').limit(1).forUpdate().executeTakeFirst();
  if (!subscription) throw notFound('Subscription');
  if (expectedPeriodEnd !== undefined && subscription.current_period_end !== expectedPeriodEnd) {
    throw new AppError(409, 'SUBSCRIPTION_CHANGED', 'This subscription was changed meanwhile; reload the page', { current_period_end: subscription.current_period_end });
  }
  return { org, subscription };
}

type Subscription = Awaited<ReturnType<typeof lockSubscription>>['subscription'];

/** The plan by code (must be on sale), or the present plan of the subscription. */
export async function choosePlan(tx: Tx, subscription: Subscription, planCode?: string) {
  const q = tx.selectFrom('plans').selectAll();
  const plan = await (planCode ? q.where('code', '=', planCode).where('status', '=', 'ACTIVE') : q.where('id', '=', subscription.plan_id)).executeTakeFirst();
  if (!plan) throw new AppError(422, 'UNKNOWN_PLAN', `Plan ${planCode} does not exist`);
  return plan;
}
type Plan = Awaited<ReturnType<typeof choosePlan>>;

/**
 * A paid period continues from its last day (the grace days were used, so they count); after a trial or an
 * ended subscription the new period starts today.
 */
export async function nextPeriod(tx: Tx, subscription: Subscription, plan: Plan): Promise<{ start: string; end: string }> {
  const paid = subscription.status === 'ACTIVE' || subscription.status === 'PAST_DUE';
  const { rows } = await sql<{ start: string; end: string }>`
    SELECT DATE_FORMAT(s.next, '%Y-%m-%d') AS start, DATE_FORMAT(s.next + INTERVAL ${PERIOD_MONTHS[plan.billing_cycle]} MONTH - INTERVAL 1 DAY, '%Y-%m-%d') AS end
    FROM (SELECT ${paid ? sql`DATE(${subscription.current_period_end}) + INTERVAL 1 DAY` : sql`DATE(${indianDate()})`} AS next) s`.execute(tx);
  return rows[0]!;
}

/** Give the organization a paid period with the price and limits of a plan. Returns the subscription id. */
export async function startPeriod(tx: Tx, org: { id: number; status: string }, before: Subscription, plan: Plan, period: { start: string; end: string }, price: string): Promise<{ subscriptionId: number; periodStart: string }> {
  // Renewed before its end, the running period simply becomes longer.
  const periodStart = period.start > indianDate() && before.live_org_id !== null ? before.current_period_start : period.start;
  const values = {
    plan_id: plan.id, status: 'ACTIVE' as const, price, billing_cycle: plan.billing_cycle,
    max_institutes: plan.max_institutes, max_students: plan.max_students, max_users: plan.max_users, trial_ends_at: null,
    current_period_start: periodStart, current_period_end: period.end,
  };
  let subscriptionId = Number(before.id);
  if (before.live_org_id !== null) await tx.updateTable('subscriptions').set(values).where('id', '=', before.id).execute();
  else subscriptionId = insertedId(await tx.insertInto('subscriptions').values({ ...values, organization_id: org.id }).executeTakeFirstOrThrow());
  // A suspension has its own reason, so a payment does not lift it.
  if (org.status === 'TRIAL') await tx.updateTable('organizations').set({ status: 'ACTIVE' }).where('id', '=', org.id).execute();
  return { subscriptionId, periodStart };
}

/** CGST and SGST inside the state of the seller, IGST to another state. Amounts in paise. */
export function splitGst(subtotalCents: number, ratePct: number, sellerState: string, supplyState: string): { cgst: number; sgst: number; igst: number } {
  if (sellerState !== supplyState) return { cgst: 0, sgst: 0, igst: Math.round((subtotalCents * ratePct) / 100) };
  const half = Math.round((subtotalCents * ratePct) / 200);
  return { cgst: half, sgst: half, igst: 0 };
}

/** The next number of the platform's own series, e.g. INV/26-27/00001. The unique key refuses a second invoice with the same one. */
async function nextInvoiceNumber(tx: Tx, config: Config, date: string): Promise<string> {
  const prefix = `${config.PLATFORM_INVOICE_PREFIX}/${financialYear(date).slice(2)}/`;
  const last = await tx.selectFrom('subscription_invoices').select('invoice_number').where('invoice_number', 'like', `${prefix}%`).orderBy('invoice_number', 'desc').limit(1).forUpdate().executeTakeFirst();
  return `${prefix}${String(Number(last?.invoice_number.slice(prefix.length) ?? 0) + 1).padStart(5, '0')}`;
}

/** Issue the invoice for the next period and queue its message. Paying it in full renews the subscription. */
export async function issueInvoice(tx: Tx, config: Config, orgId: number, planCode?: string) {
  if (!config.PLATFORM_LEGAL_NAME) throw new AppError(422, 'SELLER_NOT_CONFIGURED', 'Set the name of the seller (PLATFORM_LEGAL_NAME) on the server before the first invoice');
  const { org, subscription } = await lockSubscription(tx, orgId);
  const open = await tx.selectFrom('subscription_invoices').select('invoice_number').where('organization_id', '=', orgId).where('status', '=', 'ISSUED').executeTakeFirst();
  if (open) throw new AppError(409, 'INVOICE_OPEN', 'This organization already has an unpaid invoice; record its payment or cancel it first', { invoice_number: open.invoice_number });
  const plan = await choosePlan(tx, subscription, planCode);
  const subtotal = moneyToCents(plan.price);
  if (subtotal === 0) throw new AppError(422, 'PLAN_IS_FREE', 'This plan has no price; choose a paid plan');
  const period = await nextPeriod(tx, subscription, plan);
  const place = org.state_id === null ? undefined : await tx.selectFrom('states').select(['name', 'gst_state_code']).where('id', '=', org.state_id).executeTakeFirst();
  const gstin = config.PLATFORM_GSTIN;
  const rate = gstin ? config.PLATFORM_GST_RATE_PCT : 0;
  const sellerState = gstin?.slice(0, 2) ?? null;
  // Without a known address of the customer, the place of supply is the state of the seller.
  const supplyState = org.gstin?.slice(0, 2) ?? place?.gst_state_code ?? sellerState;
  const tax = gstin ? splitGst(subtotal, rate, sellerState!, supplyState!) : { cgst: 0, sgst: 0, igst: 0 };
  const total = subtotal + tax.cgst + tax.sgst + tax.igst;
  const today = indianDate();
  const dueDate = new Date(Date.parse(`${today}T00:00:00Z`) + config.INVOICE_DUE_DAYS * 86_400_000).toISOString().slice(0, 10);
  const number = await nextInvoiceNumber(tx, config, today);
  const invoiceId = insertedId(await tx.insertInto('subscription_invoices').values({
    organization_id: orgId, subscription_id: subscription.id, plan_id: plan.id, invoice_number: number, period_start: period.start, period_end: period.end,
    subtotal: centsToMoney(subtotal), gst_rate_pct: String(rate), cgst: centsToMoney(tax.cgst), sgst: centsToMoney(tax.sgst), igst: centsToMoney(tax.igst), total: centsToMoney(total),
    supplier_name: config.PLATFORM_LEGAL_NAME, supplier_address: config.PLATFORM_ADDRESS ?? null, supplier_gstin: gstin ?? null, sac_code: config.PLATFORM_SAC_CODE ?? null,
    billed_name: org.legal_name, billed_address: [org.address_line, place?.name, org.pin_code].filter(Boolean).join(', ') || null, billed_gstin: org.gstin, supply_state_code: supplyState,
    status: 'ISSUED', due_date: dueDate, issued_at: sql<Date>`UTC_TIMESTAMP()`,
  }).executeTakeFirstOrThrow());
  if (org.contact_email || org.contact_mobile) {
    await tx.insertInto('notification_outbox').values({
      organization_id: orgId, channel: org.contact_email ? 'EMAIL' : 'SMS', recipient: (org.contact_email ?? org.contact_mobile)!, template_code: 'SUBSCRIPTION_INVOICE',
      payload: JSON.stringify({ invoice_number: number, total: centsToMoney(total), due_date: dueDate }), send_after: sql<Date>`UTC_TIMESTAMP()`,
    }).execute();
  }
  return { invoiceId, invoice_number: number, total: centsToMoney(total), due_date: dueDate, plan_code: plan.code, period_start: period.start, period_end: period.end };
}

export interface Usage { institutes: number; active_students: number; users: number; storage_mb: number }

export async function usageOf(db: Database | Tx, orgId: number): Promise<Usage> {
  const count = async (q: { execute(): Promise<{ n: number | string | null }[]> }) => Number((await q.execute())[0]?.n ?? 0);
  const [institutes, activeStudents, users, bytes] = await Promise.all([
    count(db.selectFrom('institutes').select(({ fn }) => fn.countAll<number>().as('n')).where('organization_id', '=', orgId)),
    count(db.selectFrom('enrollments').select(({ fn }) => fn.countAll<number>().as('n')).where('organization_id', '=', orgId).where('live_student_id', 'is not', null)),
    count(db.selectFrom('memberships').select(({ fn }) => fn.count<number>('user_id').distinct().as('n')).where('organization_id', '=', orgId).where('status', '=', 'ACTIVE')),
    count(db.selectFrom('files').select(({ fn }) => fn.sum<number>('size_bytes').as('n')).where('organization_id', '=', orgId).where('deleted_at', 'is', null)),
  ]);
  return { institutes, active_students: activeStudents, users, storage_mb: Math.ceil(bytes / 1_048_576) };
}

/** Plan limit on staff logins: active members plus open invitations to new people. Checked under a lock on the subscription. */
export async function assertUserLimit(tx: Tx, orgId: number, invited: { email: string | null; mobile: string | null }): Promise<void> {
  const sub = await tx.selectFrom('subscriptions').select('max_users').where('live_org_id', '=', orgId).forUpdate().executeTakeFirst();
  if (!sub || sub.max_users === null) return;
  const members = await tx.selectFrom('memberships as m').innerJoin('users as u', 'u.id', 'm.user_id').select(['u.id', 'u.email', 'u.mobile']).distinct().where('m.organization_id', '=', orgId).where('m.status', '=', 'ACTIVE').execute();
  const people = new Set(members.flatMap((u) => [u.email, u.mobile]).filter(Boolean));
  const contact = (p: { email: string | null; mobile: string | null }) => (p.email ?? p.mobile)!;
  const known = (p: { email: string | null; mobile: string | null }) => (p.email !== null && people.has(p.email)) || (p.mobile !== null && people.has(p.mobile));
  // A second role for a colleague needs no further login.
  if (known(invited)) return;
  const pending = await tx.selectFrom('invitations').select(['email', 'mobile']).where('organization_id', '=', orgId).where('accepted_at', 'is', null).where('expires_at', '>', sql<Date>`UTC_TIMESTAMP()`).execute();
  const waiting = new Set(pending.filter((p) => !known(p)).map(contact));
  if (waiting.has(contact(invited))) return;
  if (members.length + waiting.size >= sub.max_users) {
    throw new AppError(403, 'PLAN_LIMIT', `Your plan allows ${sub.max_users} staff logins`, { max_users: sub.max_users });
  }
}
