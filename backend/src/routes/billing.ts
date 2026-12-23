import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize, requirePlatformAdmin } from '../auth/context.js';
import type { Config } from '../config.js';
import { indianDate } from '../dates.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { choosePlan, issueInvoice, lockSubscription, startPeriod, usageOf } from '../services/billing.js';
import { centsToMoney, moneyToCents } from '../services/fees.js';
import { id, isoDate, orgParams } from './params.js';

const reason = z.string().trim().min(3).max(255);
export const invoiceBody = z.object({ plan_code: z.string().min(1).max(40).optional() }).strict();
export const invoicePaymentBody = z.object({
  amount: z.number().positive().max(9_999_999_999),
  method: z.enum(['UPI', 'BANK_TRANSFER', 'CHEQUE', 'GATEWAY', 'OTHER']),
  reference_number: z.string().trim().min(2).max(100),
  paid_on: isoDate.optional(),
}).strict();
export const billingReasonBody = z.object({ reason }).strict();
export const orgStatusBody = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED', 'CANCELLED']), reason: reason.optional() }).strict();

const invoiceParams = z.object({ invoiceId: id });
const orgInvoiceParams = orgParams.extend({ invoiceId: id });
const paymentParams = invoiceParams.extend({ paymentId: id });

export function registerBillingRoutes(app: FastifyInstance, config: Config): void {
  const invoiceList = (db: Database) => db.selectFrom('subscription_invoices as i')
    .innerJoin('organizations as o', 'o.id', 'i.organization_id')
    .leftJoin('plans as p', 'p.id', 'i.plan_id')
    .select(['i.id', 'i.organization_id', 'o.display_name as organization_name', 'i.invoice_number', 'p.name as plan_name', 'i.period_start', 'i.period_end', 'i.total', 'i.status', 'i.due_date', 'i.issued_at', 'i.paid_at'])
    .select((eb) => eb.selectFrom('subscription_payments as sp').select(({ fn }) => fn.sum<string>('sp.amount').as('n')).whereRef('sp.invoice_id', '=', 'i.id').where('sp.status', '=', 'SUCCESS').as('paid'))
    .orderBy('i.id', 'desc');
  const listed = <T extends { paid: string | null }>(rows: T[]) => rows.map((r) => ({ ...r, paid: centsToMoney(moneyToCents(r.paid ?? 0)) }));

  async function invoiceDetail(invoiceId: number, orgId?: number) {
    let q = app.db.selectFrom('subscription_invoices as i').leftJoin('plans as p', 'p.id', 'i.plan_id').selectAll('i').select('p.name as plan_name').where('i.id', '=', invoiceId);
    if (orgId !== undefined) q = q.where('i.organization_id', '=', orgId);
    const invoice = await q.executeTakeFirst();
    if (!invoice) throw notFound('Invoice');
    const payments = await app.db.selectFrom('subscription_payments').select(['id', 'amount', 'method', 'reference_number', 'status', 'paid_at', 'cancel_reason']).where('invoice_id', '=', invoiceId).orderBy('id').execute();
    return { invoice, payments };
  }

  // ================= Platform team =================
  app.get('/platform/invoices', async (request) => {
    requirePlatformAdmin(request);
    const query = z.object({ status: z.enum(['ISSUED', 'PAID', 'VOID']).optional(), organization_id: id.optional() }).parse(request.query);
    let q = invoiceList(app.db).limit(500);
    if (query.status) q = q.where('i.status', '=', query.status);
    if (query.organization_id) q = q.where('i.organization_id', '=', query.organization_id);
    return { invoices: listed(await q.execute()) };
  });

  app.get('/platform/invoices/:invoiceId', async (request) => {
    requirePlatformAdmin(request);
    return invoiceDetail(invoiceParams.parse(request.params).invoiceId);
  });

  /** The invoice for the next period of the organization, on the present plan or another one. */
  app.post('/platform/organizations/:orgId/invoices', async (request, reply) => {
    requirePlatformAdmin(request);
    const { orgId } = orgParams.parse(request.params);
    const body = invoiceBody.parse(request.body ?? {});
    const invoice = await inTransaction(app.db, async (tx) => {
      const issued = await issueInvoice(tx, config, orgId, body.plan_code);
      await audit(tx, request, { organizationId: orgId, action: 'INVOICE_ISSUED', entityType: 'subscription_invoice', entityId: issued.invoiceId, newData: issued });
      return issued;
    });
    return reply.status(201).send(invoice);
  });

  async function lockInvoice(tx: Tx, invoiceId: number) {
    const known = await tx.selectFrom('subscription_invoices').select('organization_id').where('id', '=', invoiceId).executeTakeFirst();
    if (!known) throw notFound('Invoice');
    // The organization first, as when an invoice is issued, so the two cannot block each other.
    await tx.selectFrom('organizations').select('id').where('id', '=', known.organization_id).forUpdate().execute();
    const invoice = await tx.selectFrom('subscription_invoices').selectAll().where('id', '=', invoiceId).forUpdate().executeTakeFirstOrThrow();
    const { paid } = await tx.selectFrom('subscription_payments').select(({ fn }) => fn.sum<string>('amount').as('paid')).where('invoice_id', '=', invoiceId).where('status', '=', 'SUCCESS').executeTakeFirstOrThrow();
    return { invoice, orgId: Number(invoice.organization_id), paidCents: moneyToCents(paid ?? 0) };
  }

  /** Record money received. The payment that completes the invoice starts the paid period. */
  app.post('/platform/invoices/:invoiceId/payments', async (request, reply) => {
    const admin = requirePlatformAdmin(request);
    const { invoiceId } = invoiceParams.parse(request.params);
    const body = invoicePaymentBody.parse(request.body);
    const paidOn = body.paid_on ?? indianDate();
    if (paidOn > indianDate()) throw new AppError(422, 'DATE_IN_FUTURE', 'This date cannot be in the future');
    const result = await inTransaction(app.db, async (tx) => {
      const { invoice, orgId, paidCents } = await lockInvoice(tx, invoiceId);
      if (invoice.status !== 'ISSUED') throw new AppError(422, 'INVALID_STATUS', 'This is not possible in the present status', { status: invoice.status });
      const amount = Math.round(body.amount * 100);
      const openCents = moneyToCents(invoice.total) - paidCents;
      if (amount > openCents) throw new AppError(422, 'PAYMENT_ABOVE_INVOICE', 'The payment is more than the open amount of the invoice', { open: centsToMoney(openCents) });
      const paymentId = insertedId(await tx.insertInto('subscription_payments').values({ organization_id: orgId, invoice_id: invoiceId, amount: centsToMoney(amount), method: body.method, reference_number: body.reference_number, status: 'SUCCESS', paid_at: new Date(`${paidOn}T06:30:00Z`), recorded_by: admin.id }).executeTakeFirstOrThrow());
      let paidUntil: string | null = null;
      if (amount === openCents) {
        await tx.updateTable('subscription_invoices').set({ status: 'PAID', paid_at: sql<Date>`UTC_TIMESTAMP()` }).where('id', '=', invoiceId).execute();
        const { org, subscription } = await lockSubscription(tx, orgId);
        paidUntil = subscription.current_period_end;
        // The period may have been given already, by hand or before a bounced cheque was paid again.
        if (subscription.live_org_id === null || subscription.status === 'TRIALING' || subscription.current_period_end < invoice.period_end) {
          const plan = { ...(await choosePlan(tx, { ...subscription, plan_id: invoice.plan_id! })) };
          await startPeriod(tx, { id: orgId, status: org.status }, subscription, plan, { start: invoice.period_start, end: invoice.period_end }, String(invoice.subtotal));
          paidUntil = invoice.period_end;
        }
      }
      await audit(tx, request, { organizationId: orgId, action: 'INVOICE_PAYMENT_RECORDED', entityType: 'subscription_invoice', entityId: invoiceId, newData: { payment_id: paymentId, ...body, paid_on: paidOn, paid_until: paidUntil } });
      return { paymentId, status: amount === openCents ? 'PAID' : 'ISSUED', open: centsToMoney(openCents - amount), current_period_end: paidUntil };
    });
    return reply.status(201).send(result);
  });

  /** A bounced cheque or a wrong entry: the invoice is open again. The paid period stays; suspend the organization if needed. */
  app.post('/platform/invoices/:invoiceId/payments/:paymentId/cancel', async (request) => {
    requirePlatformAdmin(request);
    const { invoiceId, paymentId } = paymentParams.parse(request.params);
    const body = billingReasonBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const { orgId, invoice } = await lockInvoice(tx, invoiceId);
      const payment = await tx.selectFrom('subscription_payments').selectAll().where('id', '=', paymentId).where('invoice_id', '=', invoiceId).executeTakeFirst();
      if (!payment) throw notFound('Payment');
      if (payment.status !== 'SUCCESS') throw new AppError(422, 'INVALID_STATUS', 'This is not possible in the present status', { status: payment.status });
      const open = await tx.selectFrom('subscription_invoices').select('invoice_number').where('organization_id', '=', orgId).where('status', '=', 'ISSUED').where('id', '!=', invoiceId).executeTakeFirst();
      if (open) throw new AppError(409, 'INVOICE_OPEN', 'This organization already has an unpaid invoice; record its payment or cancel it first', { invoice_number: open.invoice_number });
      await tx.updateTable('subscription_payments').set({ status: 'FAILED', cancel_reason: body.reason }).where('id', '=', paymentId).execute();
      await tx.updateTable('subscription_invoices').set({ status: 'ISSUED', paid_at: null }).where('id', '=', invoiceId).execute();
      await audit(tx, request, { organizationId: orgId, action: 'INVOICE_PAYMENT_CANCELLED', entityType: 'subscription_invoice', entityId: invoiceId, oldData: { payment_id: paymentId, amount: payment.amount, status: invoice.status }, newData: body });
    });
    return { ok: true };
  });

  app.post('/platform/invoices/:invoiceId/void', async (request) => {
    requirePlatformAdmin(request);
    const { invoiceId } = invoiceParams.parse(request.params);
    const body = billingReasonBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const { invoice, orgId, paidCents } = await lockInvoice(tx, invoiceId);
      if (invoice.status !== 'ISSUED') throw new AppError(422, 'INVALID_STATUS', 'This is not possible in the present status', { status: invoice.status });
      if (paidCents > 0) throw new AppError(422, 'INVOICE_HAS_PAYMENTS', 'Cancel the payments of this invoice first');
      await tx.updateTable('subscription_invoices').set({ status: 'VOID', void_reason: body.reason }).where('id', '=', invoiceId).execute();
      await audit(tx, request, { organizationId: orgId, action: 'INVOICE_VOIDED', entityType: 'subscription_invoice', entityId: invoiceId, newData: body });
    });
    return { ok: true };
  });

  app.get('/platform/organizations/:orgId/usage', async (request) => {
    requirePlatformAdmin(request);
    return usageWithLimits(orgParams.parse(request.params).orgId);
  });

  /** Suspend, reactivate or close a customer. A suspended or cancelled organization can read, but change nothing. */
  app.post('/platform/organizations/:orgId/status', async (request) => {
    requirePlatformAdmin(request);
    const { orgId } = orgParams.parse(request.params);
    const body = orgStatusBody.parse(request.body);
    if (body.status !== 'ACTIVE' && !body.reason) throw new AppError(422, 'REASON_REQUIRED', 'Give a reason for this');
    await inTransaction(app.db, async (tx) => {
      const org = await tx.selectFrom('organizations').select(['status', 'suspended_reason']).where('id', '=', orgId).forUpdate().executeTakeFirst();
      if (!org) throw notFound('Organization');
      const live = await tx.selectFrom('subscriptions').select(['id', 'status']).where('live_org_id', '=', orgId).forUpdate().executeTakeFirst();
      if (body.status === 'CANCELLED' && live) {
        await tx.updateTable('subscriptions').set({ status: 'CANCELLED', auto_renew: 0, cancelled_at: sql<Date>`UTC_TIMESTAMP()`, cancel_reason: body.reason! }).where('id', '=', live.id).execute();
      }
      // Lifting a suspension during the trial leads back to the trial.
      const status = body.status === 'ACTIVE' && live?.status === 'TRIALING' ? 'TRIAL' : body.status;
      await tx.updateTable('organizations').set({ status, suspended_reason: body.status === 'ACTIVE' ? null : body.reason! }).where('id', '=', orgId).execute();
      await audit(tx, request, { organizationId: orgId, action: 'ORGANIZATION_STATUS_CHANGED', entityType: 'organization', entityId: orgId, oldData: org, newData: { ...body, status } });
    });
    return { ok: true };
  });

  // ================= The customer =================
  async function usageWithLimits(orgId: number) {
    const sub = await app.db.selectFrom('subscriptions').select(['max_institutes', 'max_students', 'max_users']).where('organization_id', '=', orgId).orderBy('id', 'desc').executeTakeFirst();
    const history = await app.db.selectFrom('organization_usage_snapshots').select(['snapshot_date', 'institutes', 'active_students', 'users', 'storage_mb']).where('organization_id', '=', orgId).orderBy('snapshot_date', 'desc').limit(31).execute();
    return { usage: await usageOf(app.db, orgId), limits: { institutes: sub?.max_institutes ?? null, active_students: sub?.max_students ?? null, users: sub?.max_users ?? null }, history };
  }

  app.get('/orgs/:orgId/usage', async (request) => {
    const { orgId } = orgParams.parse(request.params);
    await authorize(request, orgId, null, 'org.view');
    return usageWithLimits(orgId);
  });

  app.get('/orgs/:orgId/invoices', async (request) => {
    const { orgId } = orgParams.parse(request.params);
    await authorize(request, orgId, null, 'org.view');
    return { invoices: listed(await invoiceList(app.db).where('i.organization_id', '=', orgId).execute()) };
  });

  app.get('/orgs/:orgId/invoices/:invoiceId', async (request) => {
    const { orgId, invoiceId } = orgInvoiceParams.parse(request.params);
    await authorize(request, orgId, null, 'org.view');
    return invoiceDetail(invoiceId, orgId);
  });
}
