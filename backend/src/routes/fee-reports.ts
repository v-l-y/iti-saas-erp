import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { authorize } from '../auth/context.js';
import { centsToMoney, moneyToCents } from '../services/fees.js';
import { indianDate, indianDateOf } from '../dates.js';
import { assertDateRange, authorizeFlexible, movementSign } from './fees-shared.js';
import { id, instParams, isoDate } from './params.js';

function rowCents(value: string | number): number {
  return moneyToCents(String(value));
}

function sumRowsCents<T>(rows: T[], pick: (row: T) => string | number): number {
  return rows.reduce((total, row) => total + rowCents(pick(row)), 0);
}

export function registerFeeReportRoutes(app: FastifyInstance): void {
  // ================= Day book =================
  app.get('/orgs/:orgId/institutes/:instId/fee-reports/day-book', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'reports.view');
    const query = z
      .object({
        date_from: isoDate.optional(),
        date_to: isoDate.optional(),
        payment_method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'DD', 'OTHER']).optional(),
      })
      .parse(request.query);
    const from = query.date_from ?? query.date_to ?? indianDate();
    const to = query.date_to ?? from;
    assertDateRange(from, to);

    let pq = app.db
      .selectFrom('fee_payments as p')
      .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'p.student_fee_account_id').onRef('a.institute_id', '=', 'p.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'p.organization_id'))
      .innerJoin('users as u', 'u.id', 'p.collected_by')
      .select([
        'p.id', 'p.payment_number', 'p.student_fee_account_id', 'p.amount', 'p.payment_method',
        'p.reference_number', 'p.payer_name', 'p.payment_date', 'p.status', 'p.idempotency_key',
        'p.collected_by', 'u.name as collected_by_name',
        's.student_code', 's.full_name as student_name',
      ])
      .where('p.organization_id', '=', orgId)
      .where('p.institute_id', '=', instId)
      .where(indianDateOf('p.payment_date'), '>=', from)
      .where(indianDateOf('p.payment_date'), '<=', to)
      .orderBy('p.payment_date')
      .orderBy('p.id');
    if (query.payment_method) pq = pq.where('p.payment_method', '=', query.payment_method);
    const payments = await pq.execute();

    let rq = app.db
      .selectFrom('fee_refunds as r')
      .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'r.student_fee_account_id').onRef('a.institute_id', '=', 'r.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'r.organization_id'))
      .select([
        'r.id', 'r.refund_number', 'r.student_fee_account_id', 'r.amount', 'r.refund_method',
        'r.reference_number', 'r.status', 'r.refunded_at', 'r.cash_drawer_session_id',
        's.student_code', 's.full_name as student_name',
      ])
      .where('r.organization_id', '=', orgId)
      .where('r.institute_id', '=', instId)
      .where('r.status', '=', 'PAID')
      .where(indianDateOf('r.refunded_at'), '>=', from)
      .where(indianDateOf('r.refunded_at'), '<=', to)
      .orderBy('r.refunded_at')
      .orderBy('r.id');
    if (query.payment_method) {
      // Refunds are never paid by CARD or DD, so those two filters match none.
      rq = rq.where('r.refund_method', '=', query.payment_method as 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER');
    }
    const refunds = await rq.execute();

    const collectionMap = new Map<string, { payment_method: string; payment_count: number; total_amount_cents: number }>();
    for (const p of payments) {
      if (p.status !== 'POSTED') continue;
      const key = String(p.payment_method);
      const entry = collectionMap.get(key) ?? { payment_method: key, payment_count: 0, total_amount_cents: 0 };
      entry.payment_count += 1;
      entry.total_amount_cents += rowCents(p.amount);
      collectionMap.set(key, entry);
    }
    const refundMap = new Map<string, { refund_method: string; refund_count: number; total_amount_cents: number }>();
    for (const r of refunds) {
      const key = String(r.refund_method);
      const entry = refundMap.get(key) ?? { refund_method: key, refund_count: 0, total_amount_cents: 0 };
      entry.refund_count += 1;
      entry.total_amount_cents += rowCents(r.amount);
      refundMap.set(key, entry);
    }
    const collectionsByMode = [...collectionMap.values()]
      .map((m) => ({ payment_method: m.payment_method, payment_count: m.payment_count, total_amount: centsToMoney(m.total_amount_cents) }))
      .sort((a, b) => a.payment_method.localeCompare(b.payment_method));
    const refundsByMode = [...refundMap.values()]
      .map((m) => ({ refund_method: m.refund_method, refund_count: m.refund_count, total_amount: centsToMoney(m.total_amount_cents) }))
      .sort((a, b) => a.refund_method.localeCompare(b.refund_method));
    const collectedCents = [...collectionMap.values()].reduce((sum, m) => sum + m.total_amount_cents, 0);
    const refundedCents = [...refundMap.values()].reduce((sum, m) => sum + m.total_amount_cents, 0);

    return {
      date_from: from,
      date_to: to,
      payments,
      refunds,
      collectionsByMode,
      refundsByMode,
      totals: {
        collected: centsToMoney(collectedCents),
        refunded: centsToMoney(refundedCents),
        net: centsToMoney(collectedCents - refundedCents),
      },
    };
  });

  // ================= Head-wise collection =================
  app.get('/orgs/:orgId/fee-reports/head-wise-collection', async (request) => {
    const { orgId } = z.object({ orgId: id }).parse(request.params);
    const query = z
      .object({
        institute_id: id.optional(),
        session_id: id.optional(),
        batch_id: id.optional(),
        date_from: isoDate.optional(),
        date_to: isoDate.optional(),
      })
      .parse(request.query);
    const { instituteIds } = await authorizeFlexible(request, orgId, 'reports.view', query.institute_id ?? null);
    assertDateRange(query.date_from, query.date_to);

    let q = app.db
      .selectFrom('fee_payment_allocations as fpa')
      .innerJoin('fee_payments as p', (j) => j.onRef('p.id', '=', 'fpa.fee_payment_id').onRef('p.institute_id', '=', 'fpa.institute_id'))
      .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'p.student_fee_account_id').onRef('a.institute_id', '=', 'p.institute_id'))
      .innerJoin('institutes as i', (j) => j.onRef('i.id', '=', 'p.institute_id').onRef('i.organization_id', '=', 'p.organization_id'))
      .innerJoin('student_fee_charges as c', (j) => j.onRef('c.id', '=', 'fpa.student_fee_charge_id').onRef('c.institute_id', '=', 'fpa.institute_id'))
      .innerJoin('fee_heads as fh', (j) => j.onRef('fh.id', '=', 'c.fee_head_id').onRef('fh.organization_id', '=', 'c.organization_id'))
      .select([
        'p.id as payment_id', 'p.payment_date',
        'i.id as institute_id', 'i.official_name as institute_name', 'i.mis_code',
        'fh.id as fee_head_id', 'fh.head_code', 'fh.head_name',
        'fpa.allocated_amount',
      ])
      .where('p.organization_id', '=', orgId)
      .where('p.status', '=', 'POSTED')
      .where('fpa.organization_id', '=', orgId)
      .orderBy('i.id')
      .orderBy('fh.sort_order')
      .orderBy('fh.id');
    if (instituteIds) q = q.where('p.institute_id', 'in', instituteIds);
    if (query.session_id) q = q.where('a.academic_session_id', '=', query.session_id);
    if (query.batch_id) q = q.where('a.batch_id', '=', query.batch_id);
    if (query.date_from) q = q.where(indianDateOf('p.payment_date'), '>=', query.date_from);
    if (query.date_to) q = q.where(indianDateOf('p.payment_date'), '<=', query.date_to);
    const allocations = await q.execute();

    const grouped = new Map<string, {
      institute_id: number; institute_name: string; mis_code: string;
      fee_head_id: number; head_code: string; head_name: string;
      collected_cents: number; paymentIds: Set<number>;
    }>();
    for (const row of allocations) {
      const key = `${row.institute_id}:${row.fee_head_id}`;
      const entry = grouped.get(key) ?? {
        institute_id: Number(row.institute_id),
        institute_name: String(row.institute_name),
        mis_code: String(row.mis_code),
        fee_head_id: Number(row.fee_head_id),
        head_code: String(row.head_code),
        head_name: String(row.head_name),
        collected_cents: 0,
        paymentIds: new Set<number>(),
      };
      entry.collected_cents += rowCents(row.allocated_amount);
      entry.paymentIds.add(Number(row.payment_id));
      grouped.set(key, entry);
    }
    const rows = [...grouped.values()].map((entry) => ({
      institute_id: entry.institute_id,
      institute_name: entry.institute_name,
      mis_code: entry.mis_code,
      fee_head_id: entry.fee_head_id,
      head_code: entry.head_code,
      head_name: entry.head_name,
      payment_count: entry.paymentIds.size,
      collected_amount: centsToMoney(entry.collected_cents),
    }));
    const totalCents = [...grouped.values()].reduce((sum, entry) => sum + entry.collected_cents, 0);
    return { rows, totalCollected: centsToMoney(totalCents) };
  });

  // ================= Outstanding =================
  app.get('/orgs/:orgId/institutes/:instId/fee-reports/outstanding', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'reports.view');
    const query = z
      .object({
        session_id: id.optional(),
        batch_id: id.optional(),
        course_year: z.coerce.number().int().min(1).max(2).optional(),
        q: z.string().trim().max(100).optional(),
      })
      .parse(request.query);
    let q = app.db
      .selectFrom('student_fee_accounts as a')
      .innerJoin('v_fee_account_balances as v', (j) => j.onRef('v.student_fee_account_id', '=', 'a.id').onRef('v.institute_id', '=', 'a.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'a.organization_id'))
      .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'a.batch_id').onRef('b.institute_id', '=', 'a.institute_id'))
      .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .innerJoin('academic_sessions as sess', 'sess.id', 'a.academic_session_id')
      .select([
        'a.id as fee_account_id', 'a.enrollment_id', 'a.batch_id', 'a.academic_session_id',
        'a.next_due_date', 'a.account_status', 'e.status as enrollment_status',
        'e.current_course_year', 'e.prn',
        's.id as student_id', 's.student_code', 's.full_name as student_name', 's.mobile',
        'b.batch_code', 'b.id as batch_id_ref', 't.id as trade_id', 't.name as trade_name',
        'sess.id as session_id', 'sess.label as session_label',
        'v.total_debit', 'v.total_credit', 'v.balance',
      ])
      .where('a.organization_id', '=', orgId)
      .where('a.institute_id', '=', instId)
      .where(sql<boolean>`v.balance > 0`)
      .orderBy(sql`v.balance`, 'desc')
      .orderBy('s.full_name');
    if (query.session_id) q = q.where('a.academic_session_id', '=', query.session_id);
    if (query.batch_id) q = q.where('a.batch_id', '=', query.batch_id);
    if (query.course_year) q = q.where('e.current_course_year', '=', query.course_year);
    if (query.q) {
      const term = `%${query.q.replace(/[%_]/g, '\\$&')}%`;
      q = q.where((eb) => eb.or([
        eb('s.full_name', 'like', term),
        eb('s.student_code', 'like', term),
        eb('s.mobile', 'like', term),
        eb('b.batch_code', 'like', term),
      ]));
    }
    const accounts = await q.execute();
    const bySession = new Map<number, { session_id: number; session_label: string; account_count: number; outstanding_cents: number }>();
    const byBatch = new Map<number, { batch_id: number; batch_code: string; session_id: number; account_count: number; outstanding_cents: number }>();
    let totalCents = 0;
    for (const row of accounts) {
      const cents = rowCents(row.balance);
      totalCents += cents;
      const sessionId = Number(row.session_id);
      const sEntry = bySession.get(sessionId) ?? {
        session_id: sessionId,
        session_label: String(row.session_label),
        account_count: 0,
        outstanding_cents: 0,
      };
      sEntry.account_count += 1;
      sEntry.outstanding_cents += cents;
      bySession.set(sessionId, sEntry);
      const batchId = Number(row.batch_id_ref);
      const bEntry = byBatch.get(batchId) ?? {
        batch_id: batchId,
        batch_code: String(row.batch_code),
        session_id: sessionId,
        account_count: 0,
        outstanding_cents: 0,
      };
      bEntry.account_count += 1;
      bEntry.outstanding_cents += cents;
      byBatch.set(batchId, bEntry);
    }
    return {
      rows: accounts,
      totalOutstanding: centsToMoney(totalCents),
      bySession: [...bySession.values()].map((s) => ({
        session_id: s.session_id,
        session_label: s.session_label,
        account_count: s.account_count,
        outstanding_amount: centsToMoney(s.outstanding_cents),
      })),
      byBatch: [...byBatch.values()].map((b) => ({
        batch_id: b.batch_id,
        batch_code: b.batch_code,
        session_id: b.session_id,
        account_count: b.account_count,
        outstanding_amount: centsToMoney(b.outstanding_cents),
      })),
    };
  });

  // ================= Defaulters =================
  app.get('/orgs/:orgId/institutes/:instId/fee-reports/defaulters', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'reports.view');
    const query = z
      .object({
        as_on: isoDate.optional(),
        session_id: id.optional(),
        batch_id: id.optional(),
        q: z.string().trim().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(2000).optional(),
      })
      .parse(request.query);
    const asOn = query.as_on ?? indianDate();
    let q = app.db
      .selectFrom('student_fee_accounts as a')
      .innerJoin('v_fee_account_balances as v', (j) => j.onRef('v.student_fee_account_id', '=', 'a.id').onRef('v.institute_id', '=', 'a.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'a.organization_id'))
      .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'a.batch_id').onRef('b.institute_id', '=', 'a.institute_id'))
      .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .innerJoin('academic_sessions as sess', 'sess.id', 'a.academic_session_id')
      .select([
        'a.id as fee_account_id', 'a.enrollment_id', 'a.batch_id', 'a.academic_session_id',
        'a.next_due_date', 'a.account_status', 'e.status as enrollment_status', 'e.prn',
        's.id as student_id', 's.student_code', 's.full_name as student_name', 's.mobile',
        'b.batch_code', 't.name as trade_name', 'sess.label as session_label',
        'v.total_debit', 'v.total_credit', 'v.balance',
      ])
      .where('a.organization_id', '=', orgId)
      .where('a.institute_id', '=', instId)
      .where('a.account_status', '=', 'OPEN')
      .where('a.next_due_date', 'is not', null)
      .where('a.next_due_date', '<=', asOn)
      .where(sql<boolean>`v.balance > 0`)
      .orderBy('a.next_due_date')
      .orderBy(sql`v.balance`, 'desc')
      .limit(query.limit ?? 500);
    if (query.session_id) q = q.where('a.academic_session_id', '=', query.session_id);
    if (query.batch_id) q = q.where('a.batch_id', '=', query.batch_id);
    if (query.q) {
      const term = `%${query.q.replace(/[%_]/g, '\\$&')}%`;
      q = q.where((eb) => eb.or([
        eb('s.full_name', 'like', term),
        eb('s.student_code', 'like', term),
        eb('s.mobile', 'like', term),
        eb('b.batch_code', 'like', term),
      ]));
    }
    const rows = await q.execute();
    const asOnMs = Date.parse(`${asOn}T00:00:00Z`);
    const defaulters = rows.map((row) => {
      const dueMs = row.next_due_date ? Date.parse(`${row.next_due_date}T00:00:00Z`) : null;
      return {
        ...row,
        overdue_days: dueMs === null ? null : Math.max(0, Math.floor((asOnMs - dueMs) / 86_400_000)),
      };
    });
    const totalCents = defaulters.reduce((sum, row) => sum + rowCents(row.balance), 0);
    return {
      as_on: asOn,
      count: defaulters.length,
      totalOutstanding: centsToMoney(totalCents),
      defaulters,
    };
  });

  // ================= Drawer reconciliation =================
  app.get('/orgs/:orgId/institutes/:instId/fee-reports/drawer-reconciliation', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'reports.view');
    const query = z
      .object({
        date_from: isoDate.optional(),
        date_to: isoDate.optional(),
        status: z.enum(['OPEN', 'CLOSED']).optional(),
      })
      .parse(request.query);
    assertDateRange(query.date_from, query.date_to);
    let q = app.db
      .selectFrom('cash_drawer_sessions as d')
      .innerJoin('users as opened', 'opened.id', 'd.opened_by')
      .leftJoin('users as closed', 'closed.id', 'd.closed_by')
      .selectAll('d')
      .select(['opened.name as opened_by_name', 'closed.name as closed_by_name'])
      .where('d.organization_id', '=', orgId)
      .where('d.institute_id', '=', instId)
      .orderBy('d.opened_at', 'desc')
      .orderBy('d.id', 'desc')
      .limit(500);
    if (query.status) q = q.where('d.status', '=', query.status);
    if (query.date_from) q = q.where(indianDateOf('d.opened_at'), '>=', query.date_from);
    if (query.date_to) q = q.where(indianDateOf('d.opened_at'), '<=', query.date_to);
    const sessions = await q.execute();
    const sessionIds = sessions.map((s) => Number(s.id));
    const movements = sessionIds.length === 0
      ? []
      : await app.db
          .selectFrom('cash_drawer_movements')
          .select(['cash_drawer_session_id', 'movement_type', 'amount'])
          .where('organization_id', '=', orgId)
          .where('institute_id', '=', instId)
          .where('cash_drawer_session_id', 'in', sessionIds)
          .execute();
    const movementMap = new Map<number, { cash_in_cents: number; cash_out_cents: number; movement_count: number }>();
    for (const m of movements) {
      const idKey = Number(m.cash_drawer_session_id);
      const entry = movementMap.get(idKey) ?? { cash_in_cents: 0, cash_out_cents: 0, movement_count: 0 };
      const sign = movementSign(String(m.movement_type));
      const cents = rowCents(m.amount);
      if (sign > 0) entry.cash_in_cents += cents;
      else entry.cash_out_cents += cents;
      entry.movement_count += 1;
      movementMap.set(idKey, entry);
    }
    let cashInTotal = 0;
    let cashOutTotal = 0;
    let expectedTotal = 0;
    let actualTotal = 0;
    let differenceTotal = 0;
    const drawers = sessions.map((session) => {
      const m = movementMap.get(Number(session.id)) ?? { cash_in_cents: 0, cash_out_cents: 0, movement_count: 0 };
      const computedExpectedCents = rowCents(session.opening_balance) + m.cash_in_cents - m.cash_out_cents;
      const expectedCents = session.status === 'CLOSED' && session.expected_closing_balance !== null
        ? rowCents(session.expected_closing_balance)
        : computedExpectedCents;
      const actualCents = session.actual_closing_balance === null ? null : rowCents(session.actual_closing_balance);
      const differenceCents = session.difference_amount === null ? null : rowCents(session.difference_amount);
      cashInTotal += m.cash_in_cents;
      cashOutTotal += m.cash_out_cents;
      expectedTotal += expectedCents;
      if (actualCents !== null) actualTotal += actualCents;
      if (differenceCents !== null) differenceTotal += differenceCents;
      return {
        ...session,
        cash_in: centsToMoney(m.cash_in_cents),
        cash_out: centsToMoney(m.cash_out_cents),
        movement_count: m.movement_count,
        computed_expected_balance: centsToMoney(computedExpectedCents),
        expected_closing_balance: centsToMoney(expectedCents),
        actual_closing_balance: actualCents === null ? null : centsToMoney(actualCents),
        difference_amount: differenceCents === null ? null : centsToMoney(differenceCents),
        reconciled: session.status === 'CLOSED' ? differenceCents === 0 : null,
      };
    });
    return {
      drawers,
      totals: {
        cash_in: centsToMoney(cashInTotal),
        cash_out: centsToMoney(cashOutTotal),
        expected_closing_balance: centsToMoney(expectedTotal),
        actual_closing_balance: centsToMoney(actualTotal),
        difference_amount: centsToMoney(differenceTotal),
      },
    };
  });

  // ================= Waiver / refund register =================
  app.get('/orgs/:orgId/fee-reports/waiver-refund-register', async (request) => {
    const { orgId } = z.object({ orgId: id }).parse(request.params);
    const query = z
      .object({
        institute_id: id.optional(),
        status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'PAID']).optional(),
        date_from: isoDate.optional(),
        date_to: isoDate.optional(),
        limit: z.coerce.number().int().min(1).max(2000).optional(),
      })
      .parse(request.query);
    const { instituteIds } = await authorizeFlexible(request, orgId, 'reports.view', query.institute_id ?? null);
    assertDateRange(query.date_from, query.date_to);
    const waiverStatuses = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];
    const refundStatuses = ['PENDING', 'APPROVED', 'REJECTED', 'PAID', 'CANCELLED'];
    const limit = query.limit ?? 500;

    let wq = app.db
      .selectFrom('fee_waivers as w')
      .innerJoin('institutes as i', (j) => j.onRef('i.id', '=', 'w.institute_id').onRef('i.organization_id', '=', 'w.organization_id'))
      .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'w.student_fee_account_id').onRef('a.institute_id', '=', 'w.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'w.organization_id'))
      .innerJoin('users as req', 'req.id', 'w.requested_by')
      .leftJoin('users as dec', 'dec.id', 'w.decided_by')
      .selectAll('w')
      .select([
        'i.official_name as institute_name', 'i.mis_code',
        's.student_code', 's.full_name as student_name',
        'req.name as requested_by_name', 'dec.name as decided_by_name',
      ])
      .where('w.organization_id', '=', orgId)
      .orderBy('w.id', 'desc')
      .limit(limit);
    if (instituteIds) wq = wq.where('w.institute_id', 'in', instituteIds);
    if (query.status) {
      if ((waiverStatuses as string[]).includes(query.status)) {
        wq = wq.where('w.status', '=', query.status as 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED');
      } else {
        wq = wq.where(sql<boolean>`1 = 0`);
      }
    }
    if (query.date_from) wq = wq.where(indianDateOf('w.created_at'), '>=', query.date_from);
    if (query.date_to) wq = wq.where(indianDateOf('w.created_at'), '<=', query.date_to);
    const waivers = await wq.execute();

    let rq = app.db
      .selectFrom('fee_refunds as r')
      .innerJoin('institutes as i', (j) => j.onRef('i.id', '=', 'r.institute_id').onRef('i.organization_id', '=', 'r.organization_id'))
      .innerJoin('student_fee_accounts as a', (j) => j.onRef('a.id', '=', 'r.student_fee_account_id').onRef('a.institute_id', '=', 'r.institute_id'))
      .innerJoin('enrollments as e', (j) => j.onRef('e.id', '=', 'a.enrollment_id').onRef('e.institute_id', '=', 'a.institute_id'))
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'r.organization_id'))
      .innerJoin('users as req', 'req.id', 'r.requested_by')
      .leftJoin('users as dec', 'dec.id', 'r.decided_by')
      .leftJoin('users as paid', 'paid.id', 'r.paid_by')
      .selectAll('r')
      .select([
        'i.official_name as institute_name', 'i.mis_code',
        's.student_code', 's.full_name as student_name',
        'req.name as requested_by_name', 'dec.name as decided_by_name', 'paid.name as paid_by_name',
      ])
      .where('r.organization_id', '=', orgId)
      .orderBy('r.id', 'desc')
      .limit(limit);
    if (instituteIds) rq = rq.where('r.institute_id', 'in', instituteIds);
    if (query.status) {
      if ((refundStatuses as string[]).includes(query.status)) {
        rq = rq.where('r.status', '=', query.status as 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAID' | 'CANCELLED');
      } else {
        rq = rq.where(sql<boolean>`1 = 0`);
      }
    }
    if (query.date_from) rq = rq.where(indianDateOf('r.created_at'), '>=', query.date_from);
    if (query.date_to) rq = rq.where(indianDateOf('r.created_at'), '<=', query.date_to);
    const refunds = await rq.execute();

    const approvedWaiverCents = sumRowsCents(waivers.filter((w) => w.status === 'APPROVED'), (w) => w.amount);
    const paidRefundCents = sumRowsCents(refunds.filter((r) => r.status === 'PAID'), (r) => r.amount);
    return {
      waivers,
      refunds,
      totals: {
        approvedWaiverAmount: centsToMoney(approvedWaiverCents),
        paidRefundAmount: centsToMoney(paidRefundCents),
      },
    };
  });
}
