import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { loadAccess, requireUser, hasLiveSubscription } from '../auth/context.js';
import type { Database, Tx } from '../db/index.js';
import { AppError, forbidden, notFound } from '../errors.js';
import { centsToMoney, moneyToCents, type Money } from '../services/fees.js';
import { id, isoDate } from './params.js';

export const amountNumber = z
  .number()
  .finite()
  .min(0)
  .max(99_999_999.99)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'At most 2 decimal places');
export const positiveAmount = amountNumber.refine((v) => v > 0, 'Must be positive');
export const nullableAmount = z.union([amountNumber, z.null()]);

export const dateTimeInput = z
  .string()
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Use an ISO date or date-time');

export const isoDateTime = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/, 'Use an ISO date/time');

export function toDateTime(value: string | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function moneyString(value: number | string | Money): string {
  return centsToMoney(moneyToCents(value));
}

export function isDuplicateKey(error: unknown): boolean {
  return (error as { errno?: number }).errno === 1062;
}

export function duplicateKeyName(error: unknown): string | null {
  const m = String((error as { sqlMessage?: string })?.sqlMessage ?? '').match(/for key '(?:\w+\.)?(\w+)'/i);
  return m?.[1] ?? null;
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries.map(([k, v]) => [k, stable(v)]));
  }
  return value;
}

/** Deterministic SHA-256 of a request body used to detect idempotency-key reuse with a new payload. */
export function requestFingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}

export async function getInstitute(db: Database | Tx, orgId: number, instId: number) {
  const inst = await db
    .selectFrom('institutes')
    .select(['id', 'organization_id', 'official_name', 'mis_code', 'state_id', 'ownership', 'status'])
    .where('organization_id', '=', orgId)
    .where('id', '=', instId)
    .executeTakeFirst();
  if (!inst) throw notFound('Institute');
  return inst;
}

export async function loadFeeAccount(db: Database | Tx, orgId: number, instId: number, accountId: number, lock = false) {
  let q = db
    .selectFrom('student_fee_accounts')
    .selectAll()
    .where('organization_id', '=', orgId)
    .where('institute_id', '=', instId)
    .where('id', '=', accountId);
  if (lock) q = q.forUpdate();
  const account = await q.executeTakeFirst();
  if (!account) throw notFound('Fee account');
  return account;
}

export async function addDueUpdate(
  tx: Tx,
  input: {
    orgId: number;
    instId: number;
    accountId: number;
    previousDueDate: string | null;
    nextDueDate: string | null;
    changeSource: 'ACCOUNT_OPEN' | 'PAYMENT' | 'MANUAL' | 'POLICY' | 'SETTLEMENT' | 'REVERSAL' | 'WAIVER' | 'ADJUSTMENT' | 'YEAR2_CHARGE';
    reason?: string | null;
    paymentId?: number | null;
    updatedBy: number;
  },
): Promise<void> {
  await tx
    .insertInto('fee_due_updates')
    .values({
      organization_id: input.orgId,
      institute_id: input.instId,
      student_fee_account_id: input.accountId,
      fee_payment_id: input.paymentId ?? null,
      previous_due_date: input.previousDueDate,
      next_due_date: input.nextDueDate,
      change_source: input.changeSource,
      reason: input.reason ?? null,
      updated_by: input.updatedBy,
    })
    .execute();
}

export const DRAWER_IN_TYPES = new Set(['PAYMENT_IN', 'ADJUSTMENT_IN']);
export const DRAWER_OUT_TYPES = new Set(['REFUND_OUT', 'REVERSAL_OUT', 'ADJUSTMENT_OUT', 'BANK_DEPOSIT_OUT']);

export function movementSign(type: string): number {
  if (DRAWER_IN_TYPES.has(type)) return 1;
  if (DRAWER_OUT_TYPES.has(type)) return -1;
  throw new Error(`Unknown cash drawer movement type: ${type}`);
}

/** Opening balance + cash in - cash out, in cents. */
export async function drawerExpectedCents(
  db: Database | Tx,
  drawer: { id: number; institute_id: number; opening_balance: Money },
): Promise<number> {
  const movements = await db
    .selectFrom('cash_drawer_movements')
    .select(['movement_type', 'amount'])
    .where('institute_id', '=', drawer.institute_id)
    .where('cash_drawer_session_id', '=', drawer.id)
    .execute();
  let cents = moneyToCents(drawer.opening_balance);
  for (const movement of movements) {
    cents += movementSign(movement.movement_type) * moneyToCents(movement.amount);
  }
  return cents;
}

export async function findOpenDrawer(db: Database | Tx, instId: number, userId: number, lock = false) {
  let q = db
    .selectFrom('cash_drawer_sessions')
    .selectAll()
    .where('institute_id', '=', instId)
    .where('opened_by', '=', userId)
    .where('status', '=', 'OPEN');
  if (lock) q = q.forUpdate();
  return q.executeTakeFirst();
}

export async function insertDrawerMovement(
  tx: Tx,
  input: {
    orgId: number;
    instId: number;
    sessionId: number;
    movementType: 'PAYMENT_IN' | 'REFUND_OUT' | 'REVERSAL_OUT' | 'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT' | 'BANK_DEPOSIT_OUT';
    sourceType: 'PAYMENT' | 'REFUND' | 'REVERSAL' | 'MANUAL' | 'BANK_DEPOSIT';
    sourceId?: number | null;
    amount: string;
    reason?: string | null;
    createdBy: number;
  },
): Promise<number> {
  const result = await tx
    .insertInto('cash_drawer_movements')
    .values({
      organization_id: input.orgId,
      institute_id: input.instId,
      cash_drawer_session_id: input.sessionId,
      movement_type: input.movementType,
      source_type: input.sourceType,
      source_id: input.sourceId ?? null,
      amount: input.amount,
      reason: input.reason ?? null,
      created_by: input.createdBy,
    })
    .executeTakeFirstOrThrow();
  return Number(result.insertId);
}

/**
 * Authorize a permission in an explicit institute, or in any membership scope when no institute
 * is supplied. Used for organization-level fee resources (heads, templates, reports) that
 * institute-scoped accountants also need to read or operate on.
 */
export async function authorizeFlexible(
  request: FastifyRequest,
  orgId: number,
  permission: string,
  preferredInstId: number | null = null,
): Promise<{ user: ReturnType<typeof requireUser>; instituteId: number | null }> {
  const db = request.server.db;
  const user = requireUser(request);
  const org = await db.selectFrom('organizations').select('id').where('id', '=', orgId).executeTakeFirst();
  if (!org) throw notFound('Organization');

  const memberships = await db
    .selectFrom('memberships')
    .select(['institute_id'])
    .where('user_id', '=', user.id)
    .where('organization_id', '=', orgId)
    .where('status', '=', 'ACTIVE')
    .execute();
  if (memberships.length === 0) throw forbidden('You are not a member of this organization');

  const scopes: (number | null)[] = [];
  if (preferredInstId !== null) {
    scopes.push(preferredInstId);
  } else {
    if (memberships.some((m) => m.institute_id === null)) scopes.push(null);
    for (const m of memberships) {
      if (m.institute_id !== null && !scopes.includes(Number(m.institute_id))) scopes.push(Number(m.institute_id));
    }
  }

  for (const scope of scopes) {
    if (scope !== null && !memberships.some((m) => Number(m.institute_id) === scope)) continue;
    const access = await loadAccess(db, user.id, orgId, scope);
    if (!access.permissions.has(permission)) continue;
    if (access.readOnly && !permission.endsWith('.view')) {
      throw new AppError(403, 'ORGANIZATION_READ_ONLY', 'This organization is suspended; changes are not allowed');
    }
    if (!permission.endsWith('.view') && !(await hasLiveSubscription(db, orgId))) {
      throw new AppError(403, 'NO_SUBSCRIPTION', 'This organization has no active subscription');
    }
    return { user, instituteId: scope };
  }

  await db
    .insertInto('audit_logs')
    .values({
      organization_id: orgId,
      institute_id: preferredInstId,
      user_id: user.id,
      action: 'PERMISSION_DENIED',
      outcome: 'DENIED',
      new_data: JSON.stringify({ permission, method: request.method, url: request.url.slice(0, 200) }),
      ip_address: request.ip?.slice(0, 45) ?? null,
      request_id: String(request.id).slice(0, 36),
    })
    .execute();
  throw forbidden();
}

export const dateRangeQuery = z.object({
  date_from: isoDate.optional(),
  date_to: isoDate.optional(),
  institute_id: id.optional(),
});

export function assertDateRange(from?: string, to?: string): void {
  if (from && to && from > to) {
    throw new AppError(422, 'INVALID_DATE_RANGE', 'date_from must be on or before date_to');
  }
}

export function asSqlDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

export function utcNowSql() {
  return sql<Date>`UTC_TIMESTAMP()`;
}
