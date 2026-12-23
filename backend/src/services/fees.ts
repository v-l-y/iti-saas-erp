import { sql } from 'kysely';
import type { Database, Tx } from '../db/index.js';
import { AppError } from '../errors.js';

export type Money = string | number | { toString(): string };

export function moneyToCents(value: Money): number {
  const raw = String(value).trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) throw new Error(`Invalid money value: ${raw}`);
  const negative = raw.startsWith('-');
  const [whole, frac = ''] = raw.replace('-', '').split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return negative ? -cents : cents;
}

export function centsToMoney(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export async function postLedger(
  tx: Tx,
  input: {
    orgId: number;
    instId: number;
    accountId: number;
    entryType: 'CHARGE' | 'PAYMENT' | 'WAIVER' | 'REFUND' | 'REVERSAL' | 'ADJUSTMENT';
    sourceType: 'CHARGE' | 'PAYMENT' | 'WAIVER' | 'REFUND' | 'REVERSAL' | 'ADJUSTMENT';
    sourceId: number;
    debit?: string;
    credit?: string;
    narration: string;
    postedBy: number;
  },
): Promise<void> {
  await tx
    .insertInto('student_fee_ledger_entries')
    .values({
      organization_id: input.orgId,
      institute_id: input.instId,
      student_fee_account_id: input.accountId,
      entry_type: input.entryType,
      source_type: input.sourceType,
      source_id: input.sourceId,
      debit_amount: input.debit ?? '0.00',
      credit_amount: input.credit ?? '0.00',
      narration: input.narration,
      posted_at: sql<Date>`UTC_TIMESTAMP()`,
      posted_by: input.postedBy,
    })
    .execute();
}

export interface StructureMatch {
  id: number;
  cts_trade_id: number;
  reservation_category_id: number | null;
  effective_from: string;
  effective_to: string | null;
  structure_code: string;
  structure_name: string;
  version_no: number;
  institute_id: number | null;
}

/** Structure ACTIVE on the admission date, preferring an institute and category specific version. */
export async function findApplicableStructure(
  db: Database | Tx,
  input: { orgId: number; instId: number; tradeId: number; categoryId: number | null; onDate: string },
): Promise<StructureMatch | undefined> {
  let q = db
    .selectFrom('fee_structures')
    .select(['id', 'cts_trade_id', 'reservation_category_id', 'effective_from', 'effective_to', 'structure_code', 'structure_name', 'version_no', 'institute_id'])
    .where('organization_id', '=', input.orgId)
    .where('cts_trade_id', '=', input.tradeId)
    .where('status', '=', 'ACTIVE')
    .where('effective_from', '<=', input.onDate)
    .where((eb) => eb.or([eb('effective_to', 'is', null), eb('effective_to', '>=', input.onDate)]))
    .where((eb) => eb.or([eb('institute_id', '=', input.instId), eb('institute_id', 'is', null)]))
    .where((eb) => {
      const parts = [eb('reservation_category_id', 'is', null)];
      if (input.categoryId !== null) parts.push(eb('reservation_category_id', '=', input.categoryId));
      return eb.or(parts);
    })
    .orderBy(sql`institute_id IS NULL`)
    .orderBy(sql`reservation_category_id IS NULL`)
    .orderBy('version_no', 'desc')
    .limit(1);
  return q.executeTakeFirst();
}

export async function structureItems(db: Database | Tx, structureId: number) {
  return db.selectFrom('fee_structure_items').selectAll().where('fee_structure_id', '=', structureId).orderBy('course_year').orderBy('id').execute();
}

/**
 * Open the fee account for an enrollment and post the charges of the pinned structure for the
 * starting course year (each charge also posts its ledger debit). Returns null when no active
 * structure applies yet; the enrollment still exists and the account can be opened later.
 */
export async function openFeeAccount(
  tx: Tx,
  input: {
    orgId: number;
    instId: number;
    enrollmentId: number;
    batchId: number;
    batchCourseYearId: number | null;
    academicSessionId: number;
    admissionDate: string;
    tradeId: number;
    categoryId: number | null;
    courseYear: number;
    createdBy: number;
  },
): Promise<{ accountId: number; structureId: number; chargedCents: number } | null> {
  const existing = await tx
    .selectFrom('student_fee_accounts')
    .select('id')
    .where('institute_id', '=', input.instId)
    .where('enrollment_id', '=', input.enrollmentId)
    .executeTakeFirst();
  if (existing) return { accountId: Number(existing.id), structureId: 0, chargedCents: 0 };

  const structure = await findApplicableStructure(tx, {
    orgId: input.orgId,
    instId: input.instId,
    tradeId: input.tradeId,
    categoryId: input.categoryId,
    onDate: input.admissionDate,
  });
  if (!structure) return null;

  const items = await structureItems(tx, structure.id);
  if (structure.institute_id === null) {
    // A template is not checked when activated, because it has no institute; check it where it is used.
    await validateNormativeCap(tx, {
      orgId: input.orgId, instId: input.instId, tradeId: input.tradeId, effectiveFrom: structure.effective_from,
      items: items.map((i) => ({ course_year: Number(i.course_year), amount: i.amount })),
    });
  }

  const accountId = Number(
    (
      await tx
        .insertInto('student_fee_accounts')
        .values({
          organization_id: input.orgId,
          institute_id: input.instId,
          enrollment_id: input.enrollmentId,
          fee_structure_id: structure.id,
          batch_id: input.batchId,
          academic_session_id: input.academicSessionId,
          account_status: 'OPEN',
          next_due_date: null,
          created_by: input.createdBy,
        })
        .executeTakeFirstOrThrow()
    ).insertId,
  );

  let chargedCents = 0;
  for (const item of items.filter((i) => Number(i.course_year) === input.courseYear)) {
    const amount = centsToMoney(moneyToCents(item.amount));
    const charge = await tx
      .insertInto('student_fee_charges')
      .values({
        organization_id: input.orgId,
        institute_id: input.instId,
        student_fee_account_id: accountId,
        fee_head_id: item.fee_head_id,
        source_structure_item_id: item.id,
        batch_course_year_id: input.batchCourseYearId,
        course_year: input.courseYear,
        charge_type: 'STRUCTURE',
        description: `${structure.structure_name} — Year ${input.courseYear}`,
        amount,
        charged_at: sql<Date>`UTC_TIMESTAMP()`,
        created_by: input.createdBy,
      })
      .executeTakeFirstOrThrow();
    const chargeId = Number(charge.insertId);
    await postLedger(tx, {
      orgId: input.orgId,
      instId: input.instId,
      accountId,
      entryType: 'CHARGE',
      sourceType: 'CHARGE',
      sourceId: chargeId,
      debit: amount,
      narration: `Charge ${structure.structure_code} v${structure.version_no} (Year ${input.courseYear})`,
      postedBy: input.createdBy,
    });
    chargedCents += moneyToCents(amount);
  }
  return { accountId, structureId: Number(structure.id), chargedCents };
}

export interface ChargeBalance {
  chargeId: number;
  feeHeadId: number;
  amountCents: number;
  /** What the trainee has to pay for this charge: amount ± approved adjustments − waivers. */
  netCents: number;
  outstandingCents: number;
  courseYear: number;
}

/**
 * Outstanding amount of every charge of an account (amount + approved debit adjustments —
 * approved credit adjustments — payment allocations — approved waiver allocations + paid refund
 * allocations). Call inside the transaction that will allocate money, after locking charges.
 */
export async function chargeBalances(db: Database | Tx, instId: number, accountId: number, lock = false): Promise<ChargeBalance[]> {
  let chargeQuery = db
    .selectFrom('student_fee_charges')
    .select(['id', 'fee_head_id', 'amount', 'course_year'])
    .where('institute_id', '=', instId)
    .where('student_fee_account_id', '=', accountId)
    .orderBy('charged_at')
    .orderBy('id');
  if (lock) chargeQuery = chargeQuery.forUpdate();
  const charges = await chargeQuery.execute();
  if (charges.length === 0) return [];
  const chargeIds = charges.map((c) => c.id);

  const adjustments = await db
    .selectFrom('student_fee_charge_adjustments')
    .select(['student_fee_charge_id', 'adjustment_type', 'amount'])
    .where('institute_id', '=', instId)
    .where('student_fee_charge_id', 'in', chargeIds)
    .where('status', '=', 'APPROVED')
    .execute();
  const paymentAllocs = await db
    .selectFrom('fee_payment_allocations as fpa')
    .innerJoin('fee_payments as p', (j) => j.onRef('p.id', '=', 'fpa.fee_payment_id').onRef('p.institute_id', '=', 'fpa.institute_id'))
    .select(['fpa.student_fee_charge_id', 'fpa.allocated_amount'])
    .where('fpa.institute_id', '=', instId)
    .where('fpa.student_fee_charge_id', 'in', chargeIds)
    .where('p.status', '=', 'POSTED')
    .execute();
  const waiverAllocs = await db
    .selectFrom('fee_waiver_allocations')
    .select(['student_fee_charge_id', 'allocated_amount'])
    .where('institute_id', '=', instId)
    .where('student_fee_charge_id', 'in', chargeIds)
    .execute();
  const refundAllocs = await db
    .selectFrom('fee_refund_allocations')
    .select(['student_fee_charge_id', 'allocated_amount'])
    .where('institute_id', '=', instId)
    .where('student_fee_charge_id', 'in', chargeIds)
    .execute();

  const byId = new Map<number, ChargeBalance>();
  for (const c of charges) {
    byId.set(Number(c.id), {
      chargeId: Number(c.id),
      feeHeadId: Number(c.fee_head_id),
      amountCents: moneyToCents(c.amount),
      netCents: 0,
      outstandingCents: moneyToCents(c.amount),
      courseYear: Number(c.course_year),
    });
  }
  const add = (mapRows: { student_fee_charge_id: number; amount: string | number }[] | { student_fee_charge_id: number; allocated_amount: string | number }[], sign: number, key: 'amount' | 'allocated_amount') => {
    for (const row of mapRows as { student_fee_charge_id: number }[]) {
      const entry = byId.get(Number(row.student_fee_charge_id));
      if (entry) entry.outstandingCents += sign * moneyToCents((row as Record<string, Money>)[key]!);
    }
  };
  for (const a of adjustments) {
    const entry = byId.get(Number(a.student_fee_charge_id));
    if (entry) entry.outstandingCents += (a.adjustment_type === 'DEBIT' ? 1 : -1) * moneyToCents(a.amount);
  }
  add(waiverAllocs, -1, 'allocated_amount');
  for (const entry of byId.values()) entry.netCents = entry.outstandingCents;
  add(paymentAllocs, -1, 'allocated_amount');
  add(refundAllocs, 1, 'allocated_amount');

  return [...byId.values()].map((b) => ({ ...b, outstandingCents: Math.max(0, b.outstandingCents) }));
}

export interface AllocationLine {
  chargeId: number;
  amount: string;
}

/** Split an amount over the oldest unpaid charges (or validate explicitly requested lines). */
export async function allocateToCharges(
  tx: Tx,
  input: { instId: number; accountId: number; amountCents: number; requested?: { charge_id: number; amount: number }[] },
): Promise<{ lines: AllocationLine[]; allocatedCents: number }> {
  const balances = await chargeBalances(tx, input.instId, input.accountId, true);
  const byId = new Map(balances.map((b) => [b.chargeId, b]));
  const lines: AllocationLine[] = [];
  const used = new Map<number, number>();
  let remaining = input.amountCents;

  for (const req of input.requested ?? []) {
    if (used.has(req.charge_id)) throw new AppError(422, 'DUPLICATE_CHARGE_ALLOCATION', 'A charge is listed twice in allocations');
    const balance = byId.get(req.charge_id);
    if (!balance) throw new AppError(422, 'UNKNOWN_CHARGE', 'Charge does not belong to this fee account');
    const cents = moneyToCents(req.amount);
    if (cents <= 0) throw new AppError(422, 'INVALID_ALLOCATION', 'Allocation amount must be positive');
    const available = balance.outstandingCents - (used.get(req.charge_id) ?? 0);
    if (cents > available) throw new AppError(422, 'OVER_ALLOCATION', 'Allocation exceeds the charge outstanding', { chargeId: req.charge_id });
    if (cents > remaining) throw new AppError(422, 'OVER_ALLOCATION', 'Allocations cannot exceed the payment amount');
    lines.push({ chargeId: req.charge_id, amount: centsToMoney(cents) });
    used.set(req.charge_id, cents);
    remaining -= cents;
  }

  // Whatever the explicit lines did not cover goes to the oldest unpaid charges.
  for (const balance of balances) {
    if (remaining <= 0) break;
    const available = balance.outstandingCents - (used.get(balance.chargeId) ?? 0);
    if (available <= 0) continue;
    const take = Math.min(available, remaining);
    const existing = lines.find((l) => l.chargeId === balance.chargeId);
    if (existing) {
      const merged = moneyToCents(existing.amount) + take;
      existing.amount = centsToMoney(merged);
    } else {
      lines.push({ chargeId: balance.chargeId, amount: centsToMoney(take) });
    }
    used.set(balance.chargeId, (used.get(balance.chargeId) ?? 0) + take);
    remaining -= take;
  }
  return { lines, allocatedCents: input.amountCents - remaining };
}

/**
 * Allocate money paid in advance to charges posted later, so charge-wise dues agree with the ledger
 * balance. Lock the fee account before calling.
 */
export async function applyAdvance(tx: Tx, input: { orgId: number; instId: number; accountId: number }): Promise<void> {
  const balances = await chargeBalances(tx, input.instId, input.accountId, true);
  const outstanding = balances.reduce((sum, b) => sum + b.outstandingCents, 0);
  const ledger = await tx
    .selectFrom('student_fee_ledger_entries')
    .select(['debit_amount', 'credit_amount'])
    .where('institute_id', '=', input.instId)
    .where('student_fee_account_id', '=', input.accountId)
    .execute();
  const due = ledger.reduce((sum, l) => sum + moneyToCents(l.debit_amount) - moneyToCents(l.credit_amount), 0);
  let advance = Math.min(outstanding, outstanding - due);
  if (advance <= 0) return;

  const payments = await tx
    .selectFrom('fee_payments')
    .select(['id', 'amount'])
    .where('institute_id', '=', input.instId)
    .where('student_fee_account_id', '=', input.accountId)
    .where('status', '=', 'POSTED')
    .orderBy('id')
    .execute();
  for (const payment of payments) {
    if (advance <= 0) break;
    const existing = await tx
      .selectFrom('fee_payment_allocations')
      .select(['id', 'student_fee_charge_id', 'allocated_amount'])
      .where('institute_id', '=', input.instId)
      .where('fee_payment_id', '=', payment.id)
      .execute();
    let free = moneyToCents(payment.amount) - existing.reduce((sum, a) => sum + moneyToCents(a.allocated_amount), 0);
    for (const balance of balances) {
      const take = Math.min(free, advance, balance.outstandingCents);
      if (take <= 0) continue;
      const same = existing.find((a) => Number(a.student_fee_charge_id) === balance.chargeId);
      if (same) {
        await tx
          .updateTable('fee_payment_allocations')
          .set({ allocated_amount: centsToMoney(moneyToCents(same.allocated_amount) + take) })
          .where('id', '=', same.id)
          .execute();
      } else {
        await tx
          .insertInto('fee_payment_allocations')
          .values({
            organization_id: input.orgId,
            institute_id: input.instId,
            fee_payment_id: payment.id,
            student_fee_charge_id: balance.chargeId,
            allocated_amount: centsToMoney(take),
          })
          .execute();
      }
      balance.outstandingCents -= take;
      free -= take;
      advance -= take;
    }
  }
}

/** Post the charges of one pinned structure for a course year, skipping structure items already charged. */
export async function postStructureYearCharges(
  tx: Tx,
  input: { orgId: number; instId: number; accountId: number; courseYear: 1 | 2; createdBy: number },
): Promise<{ posted: number; chargedCents: number }> {
  const account = await tx
    .selectFrom('student_fee_accounts')
    .select(['id', 'fee_structure_id', 'batch_id'])
    .where('organization_id', '=', input.orgId)
    .where('institute_id', '=', input.instId)
    .where('id', '=', input.accountId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const structure = await tx
    .selectFrom('fee_structures')
    .select(['id', 'structure_code', 'structure_name', 'version_no'])
    .where('organization_id', '=', input.orgId)
    .where('id', '=', account.fee_structure_id)
    .executeTakeFirstOrThrow();
  const batchCourseYear = await tx
    .selectFrom('batch_course_years')
    .select('id')
    .where('institute_id', '=', input.instId)
    .where('batch_id', '=', account.batch_id)
    .where('course_year', '=', input.courseYear)
    .executeTakeFirst();
  const items = (await structureItems(tx, Number(structure.id))).filter((i) => Number(i.course_year) === input.courseYear);
  let posted = 0;
  let chargedCents = 0;
  for (const item of items) {
    const existing = await tx
      .selectFrom('student_fee_charges')
      .select('id')
      .where('institute_id', '=', input.instId)
      .where('student_fee_account_id', '=', input.accountId)
      .where('source_structure_item_id', '=', item.id)
      .executeTakeFirst();
    if (existing) continue;
    const amount = centsToMoney(moneyToCents(item.amount));
    const charge = await tx
      .insertInto('student_fee_charges')
      .values({
        organization_id: input.orgId,
        institute_id: input.instId,
        student_fee_account_id: input.accountId,
        fee_head_id: item.fee_head_id,
        source_structure_item_id: item.id,
        batch_course_year_id: batchCourseYear ? Number(batchCourseYear.id) : null,
        course_year: input.courseYear,
        charge_type: 'STRUCTURE',
        description: `${structure.structure_name} — Year ${input.courseYear}`,
        amount,
        charged_at: sql<Date>`UTC_TIMESTAMP()`,
        created_by: input.createdBy,
      })
      .executeTakeFirstOrThrow();
    await postLedger(tx, {
      orgId: input.orgId,
      instId: input.instId,
      accountId: input.accountId,
      entryType: 'CHARGE',
      sourceType: 'CHARGE',
      sourceId: Number(charge.insertId),
      debit: amount,
      narration: `Charge ${structure.structure_code} v${structure.version_no} (Year ${input.courseYear})`,
      postedBy: input.createdBy,
    });
    posted += 1;
    chargedCents += moneyToCents(amount);
  }
  if (posted > 0) await applyAdvance(tx, input);
  return { posted, chargedCents };
}

/**
 * Charges added by hand count towards the normative fee too. A late fine is a penalty, not a training
 * fee, so it does not. Lock the fee account before calling.
 */
export async function assertChargeWithinCap(tx: Tx, input: { orgId: number; instId: number; accountId: number; courseYear: number; addCents: number }): Promise<void> {
  const structure = await tx
    .selectFrom('student_fee_accounts as a')
    .innerJoin('fee_structures as fs', (j) => j.onRef('fs.id', '=', 'a.fee_structure_id').onRef('fs.organization_id', '=', 'a.organization_id'))
    .select(['fs.cts_trade_id', 'fs.effective_from'])
    .where('a.institute_id', '=', input.instId)
    .where('a.id', '=', input.accountId)
    .executeTakeFirstOrThrow();
  const charges = await tx
    .selectFrom('student_fee_charges')
    .select(['id', 'amount'])
    .where('institute_id', '=', input.instId)
    .where('student_fee_account_id', '=', input.accountId)
    .where('course_year', '=', input.courseYear)
    .where('charge_type', '!=', 'LATE_FINE')
    .execute();
  const adjustments = charges.length === 0 ? [] : await tx
    .selectFrom('student_fee_charge_adjustments')
    .select(['adjustment_type', 'amount'])
    .where('institute_id', '=', input.instId)
    .where('student_fee_charge_id', 'in', charges.map((c) => c.id))
    .where('status', '=', 'APPROVED')
    .execute();
  const total = charges.reduce((sum, c) => sum + moneyToCents(c.amount), 0)
    + adjustments.reduce((sum, a) => sum + (a.adjustment_type === 'DEBIT' ? 1 : -1) * moneyToCents(a.amount), 0)
    + input.addCents;
  await validateNormativeCap(tx, {
    orgId: input.orgId, instId: input.instId, tradeId: Number(structure.cts_trade_id), effectiveFrom: structure.effective_from,
    items: [{ course_year: input.courseYear, amount: centsToMoney(total) }],
  });
}

export interface NormativeCap {
  base_annual_fee: Money;
  escalation_pct: Money;
  escalation_start_year: number | null;
  escalation_method: 'SIMPLE' | 'COMPOUND' | 'NOT_SPECIFIED';
}

/**
 * The most a private ITI may charge in a year: the amount confirmed for that year, else the base fee with the yearly
 * increase, the first one in the start year. SIMPLE takes the percentage of the base fee each year, COMPOUND of the
 * year before; without a method only the base fee counts.
 */
export function normativeLimitCents(cap: NormativeCap, confirmed: Money | undefined, feeYear: number): number {
  if (confirmed !== undefined) return moneyToCents(confirmed);
  const base = moneyToCents(cap.base_annual_fee);
  const years = cap.escalation_start_year === null ? 0 : Math.max(0, feeYear - cap.escalation_start_year + 1);
  const rate = Number(cap.escalation_pct) / 100;
  if (cap.escalation_method === 'SIMPLE') return Math.round(base * (1 + rate * years));
  if (cap.escalation_method === 'COMPOUND') return Math.round(base * (1 + rate) ** years);
  return base;
}

/**
 * Private ITI fee structure total per course year cannot exceed the applicable DGT/State normative
 * fee (see normativeLimitCents).
 */
export async function validateNormativeCap(
  db: Database | Tx,
  input: { orgId: number; instId: number | null; tradeId: number; effectiveFrom: string; items: { course_year: number; amount: Money }[] },
): Promise<void> {
  if (input.instId === null) return; // organization templates are not a charge on a private ITI
  const inst = await db.selectFrom('institutes').select(['ownership', 'state_id']).where('organization_id', '=', input.orgId).where('id', '=', input.instId).executeTakeFirst();
  if (!inst || inst.ownership !== 'PRIVATE') return;
  const trade = await db.selectFrom('cts_trades').select('trade_type').where('id', '=', input.tradeId).executeTakeFirst();
  if (!trade) return;
  const cap = await db
    .selectFrom('normative_fee_caps')
    .select(['id', 'base_annual_fee', 'escalation_pct', 'escalation_start_year', 'escalation_method'])
    .where('trade_type', '=', trade.trade_type)
    .where('effective_from', '<=', input.effectiveFrom)
    .where((eb) => eb.or([eb('effective_to', 'is', null), eb('effective_to', '>=', input.effectiveFrom)]))
    .where((eb) => eb.or([eb('state_id', '=', inst.state_id), eb('state_id', 'is', null)]))
    .orderBy(sql`state_id IS NULL`)
    .orderBy('effective_from', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (!cap) return;
  const startYear = Number(input.effectiveFrom.slice(0, 4));
  const yearly = await db.selectFrom('normative_fee_yearly').selectAll().where('normative_fee_cap_id', '=', cap.id).execute();
  const totals = new Map<number, number>();
  for (const item of input.items) {
    totals.set(item.course_year, (totals.get(item.course_year) ?? 0) + moneyToCents(item.amount));
  }
  for (const [courseYear, total] of totals) {
    const feeYear = startYear + (courseYear - 1);
    const confirmed = yearly.find((y) => Number(y.fee_year) === feeYear);
    const capCents = normativeLimitCents(cap, confirmed?.annual_fee, feeYear);
    if (total > capCents) {
      throw new AppError(422, 'NORMATIVE_FEE_EXCEEDED', 'A private ITI cannot charge above the applicable normative fee', {
        course_year: courseYear,
        fee_year: feeYear,
        total: centsToMoney(total),
        cap: centsToMoney(capCents),
        normative_fee_cap_id: Number(cap.id),
      });
    }
  }
}
