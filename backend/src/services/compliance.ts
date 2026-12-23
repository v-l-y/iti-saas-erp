import { sql } from 'kysely';
import type { Config } from '../config.js';
import { indianDate } from '../dates.js';
import type { Database, Tx } from '../db/index.js';
import { AppError } from '../errors.js';
import { addMonths } from './results.js';

/** Affiliation Norms 2025: 4.3(vii) for the length of the MoU, Table 13 for the size of the industry. */
export const DST_LIMITS = {
  ENGINEERING: { years: 3, employees: 40, turnover: 10_000_000 },
  NON_ENGINEERING: { years: 2, employees: 6, turnover: 1_000_000 },
} as const;

/** Only a government ITI graded 2.0 or more may admit private candidates. */
export const PRIVATE_CANDIDATE_MIN_GRADE = 2;
/** Affiliation Norms 2025, 2.5.5.4 and 3.6: valid six years, renewal is applied for one year before the end. */
export const AFFILIATION_YEARS = 6;
const RENEWAL_NOTICE_MONTHS = 12;
/** 4.3(viii): apply again at least six months before the MoU ends. */
const DST_NOTICE_MONTHS = 6;
const RECORD_NOTICE_DAYS = 30;

export const INSTRUCTOR_TYPES = ['TRADE_INSTRUCTOR', 'WORKSHOP_CALC_SCIENCE', 'ENGINEERING_DRAWING', 'EMPLOYABILITY_SKILLS'] as const;

export const thirdShiftCodes = (config: Config) => config.THIRD_SHIFT_SIDH_CODES.split(',').map((s) => Number(s.trim())).filter(Boolean);

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export type ReminderCode =
  | 'AFFILIATION_EXPIRED' | 'AFFILIATION_RENEWAL_DUE' | 'AFFILIATION_DATE_MISSING'
  | 'DST_MOU_MISSING' | 'DST_REAPPLY_DUE' | 'THIRD_SHIFT_EXCESS'
  | 'RECORD_OVERDUE' | 'RECORD_DUE' | 'INSTRUCTOR_NO_IPRN' | 'UNIT_NO_INSTRUCTOR';

export interface Reminder {
  code: ReminderCode;
  urgent: boolean;
  institute_id: number;
  due_date: string | null;
  /** What it is about: a unit, an instructor or a record type. */
  subject: string | null;
}

/** Everything an institute has to act on, the most urgent first. Works for one or more institutes of an organization. */
export async function complianceReminders(db: Database | Tx, config: Config, orgId: number, instituteIds: number[] | null): Promise<Reminder[]> {
  const today = indianDate();
  let institutesQuery = db.selectFrom('institutes').select(['id', 'affiliation_valid_until']).where('organization_id', '=', orgId).where('status', '=', 'ACTIVE');
  if (instituteIds) {
    if (instituteIds.length === 0) return [];
    institutesQuery = institutesQuery.where('id', 'in', instituteIds);
  }
  const institutes = await institutesQuery.execute();
  if (institutes.length === 0) return [];
  const ids = institutes.map((i) => Number(i.id));
  const [units, mous, mapped, staff, records] = await Promise.all([
    db.selectFrom('trade_units as u').innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .select(['u.id', 'u.institute_id', 'u.cts_trade_id', 'u.sidh_shift_no', 'u.unit_no', 'u.training_mode', 't.name as trade_name'])
      .where('u.institute_id', 'in', ids).where('u.status', '=', 'ACTIVE').orderBy('t.name').orderBy('u.unit_no').execute(),
    db.selectFrom('dst_mous').select(['trade_unit_id', 'mou_start_date', 'mou_end_date']).where('institute_id', 'in', ids).where('status', '=', 'APPROVED').execute(),
    db.selectFrom('instructor_assignments as a')
      .innerJoin('staff_members as s', (j) => j.onRef('s.institute_id', '=', 'a.institute_id').onRef('s.id', '=', 'a.staff_member_id'))
      .select('a.trade_unit_id').distinct()
      .where('a.institute_id', 'in', ids).where('a.subject_role', '=', 'TRADE').where('a.nims_mapping_status', '=', 'MAPPED').where('s.status', '=', 'ACTIVE').where('s.nims_status', '=', 'APPROVED')
      .where((eb) => eb.or([eb('a.assigned_to', 'is', null), eb('a.assigned_to', '>=', today)])).execute(),
    db.selectFrom('staff_members').select(['institute_id', 'full_name']).where('institute_id', 'in', ids).where('status', '=', 'ACTIVE').where('staff_type', 'in', INSTRUCTOR_TYPES).where('nims_status', '!=', 'APPROVED').orderBy('full_name').execute(),
    db.selectFrom('institute_compliance_records').select(['institute_id', 'record_type', 'title', 'valid_until', 'next_due_date']).where('institute_id', 'in', ids).orderBy('record_date').orderBy('id').execute(),
  ]);

  const out: Reminder[] = [];
  const add = (code: ReminderCode, instituteId: number | string, urgent: boolean, due: string | null = null, subject: string | null = null) =>
    out.push({ code, urgent, institute_id: Number(instituteId), due_date: due, subject });

  for (const inst of institutes) {
    const until = inst.affiliation_valid_until;
    if (!until) add('AFFILIATION_DATE_MISSING', inst.id, false);
    else if (until < today) add('AFFILIATION_EXPIRED', inst.id, true, until);
    else if (addMonths(until, -RENEWAL_NOTICE_MONTHS) <= today) add('AFFILIATION_RENEWAL_DUE', inst.id, true, until);
  }

  const mappedUnits = new Set(mapped.map((m) => Number(m.trade_unit_id)));
  const third = thirdShiftCodes(config);
  const trades = new Map<string, { instituteId: number; trade: string; base: number; third: number }>();
  for (const u of units) {
    const name = `${u.trade_name}, unit ${u.unit_no}, shift ${u.sidh_shift_no}`;
    if (!mappedUnits.has(Number(u.id))) add('UNIT_NO_INSTRUCTOR', u.institute_id, true, null, name);
    if (u.training_mode === 'DST') {
      const ends = mous.filter((m) => Number(m.trade_unit_id) === Number(u.id) && m.mou_end_date >= today).map((m) => m.mou_end_date).sort();
      const last = ends.at(-1);
      if (!last) add('DST_MOU_MISSING', u.institute_id, true, null, name);
      else if (addMonths(last, -DST_NOTICE_MONTHS) <= today) add('DST_REAPPLY_DUE', u.institute_id, true, last, name);
    }
    const key = `${u.institute_id}:${u.cts_trade_id}`;
    const count = trades.get(key) ?? { instituteId: Number(u.institute_id), trade: u.trade_name, base: 0, third: 0 };
    if (third.includes(u.sidh_shift_no)) count.third++;
    else count.base++;
    trades.set(key, count);
  }
  for (const t of trades.values()) if (t.third > t.base) add('THIRD_SHIFT_EXCESS', t.instituteId, true, null, t.trade);

  for (const s of staff) add('INSTRUCTOR_NO_IPRN', s.institute_id, false, null, s.full_name);

  // The newest record of a kind replaces the older ones; free-text records are told apart by their title.
  const newest = new Map<string, (typeof records)[number]>();
  for (const r of records) newest.set(`${r.institute_id}:${r.record_type}:${r.record_type === 'OTHER' ? r.title.toLowerCase() : ''}`, r);
  for (const r of newest.values()) {
    const due = [r.valid_until, r.next_due_date].filter((d): d is string => d !== null).sort()[0];
    if (!due || due > addDays(today, RECORD_NOTICE_DAYS)) continue;
    add(due < today ? 'RECORD_OVERDUE' : 'RECORD_DUE', r.institute_id, due < today, due, r.record_type === 'OTHER' ? r.title : r.record_type);
  }
  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'));
}

/** A DST unit takes trainees only while an approved MoU with an industry partner is running (4.3(i)). */
export async function assertDstMou(db: Database | Tx, instId: number, tradeUnitId: number, onDate: string): Promise<void> {
  const unit = await db.selectFrom('trade_units').select('training_mode').where('institute_id', '=', instId).where('id', '=', tradeUnitId).executeTakeFirstOrThrow();
  if (unit.training_mode !== 'DST') return;
  const mou = await db.selectFrom('dst_mous').select('id').where('institute_id', '=', instId).where('trade_unit_id', '=', tradeUnitId).where('status', '=', 'APPROVED').where('mou_start_date', '<=', onDate).where('mou_end_date', '>=', onDate).executeTakeFirst();
  if (!mou) throw new AppError(422, 'DST_MOU_REQUIRED', 'This DST unit has no approved MoU with an industry partner on the admission date');
}

/** Private candidates: only government ITIs, and only with a grade of 2.0 or more. */
export async function assertPrivateCandidate(db: Database | Tx, instId: number, ownership: 'GOVT' | 'PRIVATE'): Promise<void> {
  if (ownership !== 'GOVT') throw new AppError(422, 'PRIVATE_CANDIDATE_GOVT_ONLY', 'Only a government ITI can admit private candidates');
  const grading = await db.selectFrom('institute_gradings as g').innerJoin('academic_sessions as s', 's.id', 'g.academic_session_id').select('g.grading_score').where('g.institute_id', '=', instId).orderBy('s.session_year', 'desc').orderBy('s.id', 'desc').executeTakeFirst();
  if (!grading || Number(grading.grading_score) < PRIVATE_CANDIDATE_MIN_GRADE) {
    throw new AppError(422, 'GRADING_TOO_LOW', 'Private candidates need a recorded DGT grading of 2.0 or more', { grading_score: grading ? Number(grading.grading_score) : null });
  }
}

/** Last day of a period of whole years that starts on a date. */
export async function lastDayAfterYears(db: Database | Tx, start: string, years: number): Promise<string> {
  const { rows } = await sql<{ end: string }>`SELECT DATE_FORMAT(DATE(${start}) + INTERVAL ${years} YEAR - INTERVAL 1 DAY, '%Y-%m-%d') AS end`.execute(db);
  return rows[0]!.end;
}
