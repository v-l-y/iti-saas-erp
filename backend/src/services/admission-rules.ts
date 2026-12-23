import type { Config } from '../config.js';
import { indianDate } from '../dates.js';
import type { Database, Tx } from '../db/index.js';
import { AppError } from '../errors.js';
import { centsToMoney, moneyToCents } from './fees.js';

/** DGT order of 24.09.2025: nobody is admitted again in the trade in which they hold the NTC; another trade is allowed. */
export async function assertNotCertified(db: Database | Tx, orgId: number, studentId: number, tradeId: number): Promise<void> {
  const held = await db.selectFrom('student_certificates as c')
    .innerJoin('enrollments as e', (j) => j.onRef('e.institute_id', '=', 'c.institute_id').onRef('e.id', '=', 'c.enrollment_id'))
    .innerJoin('batches as b', (j) => j.onRef('b.institute_id', '=', 'e.institute_id').onRef('b.id', '=', 'e.batch_id'))
    .innerJoin('trade_units as u', (j) => j.onRef('u.institute_id', '=', 'b.institute_id').onRef('u.id', '=', 'b.trade_unit_id'))
    .select('c.certificate_number').where('c.organization_id', '=', orgId).where('e.student_id', '=', studentId).where('u.cts_trade_id', '=', tradeId)
    .where('c.certificate_type', '=', 'NTC').where('c.status', 'in', ['RECEIVED', 'HANDED_OVER']).executeTakeFirst();
  if (held) throw new AppError(422, 'TRADE_ALREADY_CERTIFIED', 'This person already holds the NTC of this trade; admission is possible only in another trade', { certificate_number: held.certificate_number });
}

/** The student is under training for the same trade and session in another ITI: the admission here is for a transfer. */
export async function comesByTransfer(db: Database | Tx, orgId: number, instId: number, studentId: number, batch: { tradeId: number; sessionId: number }): Promise<boolean> {
  const live = await db.selectFrom('enrollments as e')
    .innerJoin('batches as b', (j) => j.onRef('b.institute_id', '=', 'e.institute_id').onRef('b.id', '=', 'e.batch_id'))
    .innerJoin('trade_units as u', (j) => j.onRef('u.institute_id', '=', 'b.institute_id').onRef('u.id', '=', 'b.trade_unit_id'))
    .innerJoin('academic_intakes as i', 'i.id', 'b.academic_intake_id')
    .select('e.id').where('e.organization_id', '=', orgId).where('e.institute_id', '!=', instId).where('e.live_student_id', '=', studentId)
    .where('u.cts_trade_id', '=', batch.tradeId).where('i.academic_session_id', '=', batch.sessionId).executeTakeFirst();
  return live !== undefined;
}

/**
 * Transfer to another ITI: up to the 25th week of the training year, with all dues paid (DGT examination guidelines,
 * 3.1(iv)), and not for admissions of an extended period (DGT, 09.10.2026). DGT can allow an exception to the dates by order.
 */
export async function assertTransfer(db: Database | Tx, config: Config, instId: number, enrollmentId: number, exceptionOrder: string | null): Promise<void> {
  const row = await db.selectFrom('enrollments as e')
    .innerJoin('admissions as a', (j) => j.onRef('a.institute_id', '=', 'e.institute_id').onRef('a.id', '=', 'e.admission_id'))
    .innerJoin('batches as b', (j) => j.onRef('b.institute_id', '=', 'e.institute_id').onRef('b.id', '=', 'e.batch_id'))
    .innerJoin('academic_intakes as i', 'i.id', 'b.academic_intake_id')
    .leftJoin('batch_course_years as y', (j) => j.onRef('y.institute_id', '=', 'e.institute_id').onRef('y.batch_id', '=', 'e.batch_id').onRef('y.course_year', '=', 'e.current_course_year'))
    .leftJoin('v_fee_account_balances as f', (j) => j.onRef('f.institute_id', '=', 'e.institute_id').onRef('f.enrollment_id', '=', 'e.id'))
    .select(['a.admission_date', 'e.transferred_from_enrollment_id', 'i.no_transfer_from', 'i.training_start_date', 'y.training_start_date as year_start', 'f.balance'])
    .where('e.institute_id', '=', instId).where('e.id', '=', enrollmentId).executeTakeFirstOrThrow();
  const due = moneyToCents(row.balance ?? 0);
  if (due > 0) throw new AppError(422, 'DUES_PENDING', 'The trainee still owes fees; a transfer needs all dues paid', { balance: centsToMoney(due) });
  if (exceptionOrder) return;
  // After an earlier transfer the admission date here is not the date of the first admission.
  if (row.no_transfer_from && row.transferred_from_enrollment_id === null && row.admission_date && row.admission_date >= row.no_transfer_from) {
    throw new AppError(422, 'TRANSFER_NOT_ALLOWED', 'DGT allows no change of ITI for admissions of the extended period; an exception needs an order', { no_transfer_from: row.no_transfer_from });
  }
  const start = row.year_start ?? row.training_start_date;
  const week = Math.floor((Date.parse(indianDate()) - Date.parse(start)) / (7 * 86_400_000)) + 1;
  if (config.TRANSFER_LAST_WEEK > 0 && week > config.TRANSFER_LAST_WEEK) {
    throw new AppError(422, 'TRANSFER_TOO_LATE', 'A transfer is possible only up to the 25th week of the training year; an exception needs an order', { week, last_week: config.TRANSFER_LAST_WEEK });
  }
}

export interface CategorySeats { id: number; code: string; name: string; percentage: number; seats: number; taken: number }

/** Seats by percentage, rounded so that they add up: whole parts first, then the largest remainders. */
export function splitSeats(total: number, percentages: number[]): number[] {
  const exact = percentages.map((p) => (total * p) / 100);
  const seats = exact.map((n) => Math.floor(n + 1e-9));
  const order = exact.map((n, i) => ({ i, rest: n - seats[i]! })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  let left = Math.round(exact.reduce((a, b) => a + b, 0)) - seats.reduce((a, b) => a + b, 0);
  for (const { i } of order) {
    if (left <= 0) break;
    seats[i]! += 1;
    left -= 1;
  }
  return seats;
}

/**
 * Seats of each trade of an ITI by reservation category, against the admissions that hold a seat. A guide only: how
 * seats are rounded per trade is decided by the counselling board, so nothing is refused here.
 */
export async function reservationByTrade(db: Database, instId: number, sessionId: number) {
  const context = await db.selectFrom('institutes as i').innerJoin('academic_sessions as s', (j) => j.on('s.id', '=', sessionId)).select(['i.state_id', 's.session_year']).where('i.id', '=', instId).executeTakeFirst();
  if (!context) throw new AppError(422, 'UNKNOWN_SESSION', 'Academic session not found');
  const [rules, matrix, taken] = await Promise.all([
    db.selectFrom('state_reservation_rules as r').leftJoin('reservation_categories as c', 'c.id', 'r.reservation_category_id').leftJoin('horizontal_quotas as h', 'h.id', 'r.horizontal_quota_id')
      .select(['r.reservation_category_id', 'r.horizontal_quota_id', 'r.percentage', 'r.source_reference', 'c.code as category_code', 'c.name as category_name', 'h.code as quota_code', 'h.name as quota_name'])
      .where('r.state_id', '=', context.state_id).where('r.admission_year', '=', context.session_year).orderBy('r.percentage', 'desc').orderBy('r.id').execute(),
    db.selectFrom('trade_unit_seat_matrix as m').innerJoin('trade_units as u', (j) => j.onRef('u.institute_id', '=', 'm.institute_id').onRef('u.id', '=', 'm.trade_unit_id')).innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .select(['t.id', 't.name']).select(({ fn }) => fn.sum<string>('m.seats_in_matrix').as('seats')).where('m.institute_id', '=', instId).where('m.academic_session_id', '=', sessionId).groupBy(['t.id', 't.name']).orderBy('t.name').execute(),
    db.selectFrom('admissions as a').innerJoin('batches as b', (j) => j.onRef('b.institute_id', '=', 'a.institute_id').onRef('b.id', '=', 'a.batch_id'))
      .innerJoin('academic_intakes as i', 'i.id', 'b.academic_intake_id').innerJoin('trade_units as u', (j) => j.onRef('u.institute_id', '=', 'b.institute_id').onRef('u.id', '=', 'b.trade_unit_id'))
      .select(['u.cts_trade_id', 'a.seat_category_id', 'a.horizontal_quota_id']).select(({ fn }) => fn.countAll<string>().as('n'))
      .where('a.institute_id', '=', instId).where('i.academic_session_id', '=', sessionId).where('a.status', 'in', ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'])
      .groupBy(['u.cts_trade_id', 'a.seat_category_id', 'a.horizontal_quota_id']).execute(),
  ]);
  const vertical = rules.filter((r) => r.reservation_category_id !== null);
  const horizontal = rules.filter((r) => r.horizontal_quota_id !== null);
  const trades = matrix.map((trade) => {
    const total = Number(trade.seats);
    const own = taken.filter((a) => Number(a.cts_trade_id) === Number(trade.id));
    const sum = (pick: (a: (typeof own)[number]) => boolean) => own.filter(pick).reduce((n, a) => n + Number(a.n), 0);
    const split = splitSeats(total, vertical.map((r) => Number(r.percentage)));
    return {
      trade_id: Number(trade.id), trade_name: trade.name, seats: total, taken: sum(() => true),
      categories: vertical.map((r, i): CategorySeats => ({ id: Number(r.reservation_category_id), code: r.category_code!, name: r.category_name!, percentage: Number(r.percentage), seats: split[i]!, taken: sum((a) => Number(a.seat_category_id) === Number(r.reservation_category_id)) })),
      quotas: horizontal.map((r): CategorySeats => ({ id: Number(r.horizontal_quota_id), code: r.quota_code!, name: r.quota_name!, percentage: Number(r.percentage), seats: Math.round((total * Number(r.percentage)) / 100), taken: sum((a) => a.horizontal_quota_id !== null && Number(a.horizontal_quota_id) === Number(r.horizontal_quota_id)) })),
    };
  });
  return { rules_known: vertical.length > 0, sources: [...new Set(rules.map((r) => r.source_reference))], trades };
}
