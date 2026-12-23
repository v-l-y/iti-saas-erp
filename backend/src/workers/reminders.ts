import { sql } from 'kysely';
import { hasLiveSubscription, loadAccess } from '../auth/context.js';
import type { Config } from '../config.js';
import { indianDate } from '../dates.js';
import { inTransaction, type Database, type Tx } from '../db/index.js';
import { complianceReminders } from '../services/compliance.js';

export interface ReminderResult {
  feeDue: number;
  complianceDigests: number;
}

interface Rule {
  organization_id: number;
  institute_id: number;
  institute: string;
  channel: 'EMAIL' | 'SMS' | 'WHATSAPP';
  language: 'en' | 'hi';
  every_days: number;
}

/** Messages to people leave only during the day in India. */
const FIRST_HOUR = 9;
const LAST_HOUR = 19;

/** Queue the automatic messages that institutes have switched on. Every rule is worked once per Indian calendar day. */
export async function runReminders(db: Database, config: Config, now: Date = new Date()): Promise<ReminderResult> {
  const result: ReminderResult = { feeDue: 0, complianceDigests: 0 };
  const hour = new Date(now.getTime() + 330 * 60_000).getUTCHours();
  if (hour < FIRST_HOUR || hour >= LAST_HOUR) return result;
  const today = indianDate(now);
  const waiting = sql<boolean>`(r.last_run_on IS NULL OR r.last_run_on < ${today})`;

  const rules = await db.selectFrom('institute_notification_rules as r')
    .innerJoin('institutes as i', 'i.id', 'r.institute_id').innerJoin('organizations as o', 'o.id', 'r.organization_id')
    .select(['r.organization_id', 'r.institute_id', 'r.rule_code', 'r.channel', 'r.language', 'r.every_days', 'i.official_name', 'i.short_name'])
    .where('r.is_enabled', '=', 1).where(waiting).where('i.status', '=', 'ACTIVE').where('o.status', 'in', ['TRIAL', 'ACTIVE']).execute();

  for (const row of rules) {
    const rule: Rule = { ...row, organization_id: Number(row.organization_id), institute_id: Number(row.institute_id), institute: row.short_name ?? row.official_name };
    if (!(await hasLiveSubscription(db, rule.organization_id, config.SUBSCRIPTION_GRACE_DAYS))) continue;
    await inTransaction(db, async (tx) => {
      // Claiming the day first keeps two workers from sending twice.
      const claimed = await tx.updateTable('institute_notification_rules as r').set({ last_run_on: today }).where('r.institute_id', '=', rule.institute_id).where('r.rule_code', '=', row.rule_code).where('r.is_enabled', '=', 1).where(waiting).executeTakeFirst();
      if (Number(claimed.numUpdatedRows) === 0) return;
      if (row.rule_code === 'FEE_DUE') result.feeDue += await queueFeeDue(tx, rule, today);
      else result.complianceDigests += await queueComplianceDigest(tx, config, rule);
    });
  }
  return result;
}

/** People who got this message within the last `every_days` days. */
async function recentlyTold(tx: Tx, rule: Rule, template: string): Promise<Set<number>> {
  const rows = await tx.selectFrom('notification_outbox').select('reference_id').where('institute_id', '=', rule.institute_id).where('template_code', '=', template)
    .where('created_at', '>', sql<Date>`UTC_TIMESTAMP() - INTERVAL ${rule.every_days * 24 - 12} HOUR`).execute();
  return new Set(rows.map((r) => Number(r.reference_id)));
}

async function queue(tx: Tx, rule: Rule, template: string, messages: { reference: number; recipient: string | null; payload: Record<string, unknown> }[]): Promise<number> {
  const told = await recentlyTold(tx, rule, template);
  const rows = messages.filter((m) => m.recipient && !told.has(m.reference)).map((m) => ({
    organization_id: rule.organization_id, institute_id: rule.institute_id, channel: rule.channel, recipient: m.recipient!, template_code: template, reference_id: m.reference,
    payload: JSON.stringify({ ...m.payload, institute: rule.institute, language: rule.language }), send_after: sql<Date>`UTC_TIMESTAMP()`,
  }));
  for (let i = 0; i < rows.length; i += 200) await tx.insertInto('notification_outbox').values(rows.slice(i, i + 200)).execute();
  return rows.length;
}

/** Trainees in training or just finished who owe something, unless the office agreed a later date with them. */
async function queueFeeDue(tx: Tx, rule: Rule, today: string): Promise<number> {
  const accounts = await tx.selectFrom('v_fee_account_balances as b')
    .innerJoin('enrollments as e', (j) => j.onRef('e.institute_id', '=', 'b.institute_id').onRef('e.id', '=', 'b.enrollment_id'))
    .innerJoin('students as s', (j) => j.onRef('s.organization_id', '=', 'b.organization_id').onRef('s.id', '=', 'e.student_id'))
    .select(['b.student_fee_account_id', 'b.balance', 'b.next_due_date', 's.full_name', 's.full_name_hi', 's.mobile', 's.email'])
    .where('b.institute_id', '=', rule.institute_id).where('b.account_status', '=', 'OPEN').where('b.balance', '>', '0')
    .where('e.status', 'in', ['PROVISIONAL', 'ACTIVE', 'COMPLETED'])
    .where((eb) => eb.or([eb('b.next_due_date', 'is', null), eb('b.next_due_date', '<=', today)])).execute();
  return queue(tx, rule, 'FEE_DUE', accounts.map((a) => ({
    reference: Number(a.student_fee_account_id), recipient: rule.channel === 'EMAIL' ? a.email : a.mobile,
    payload: { name: (rule.language === 'hi' && a.full_name_hi) || a.full_name, amount: String(a.balance), due_date: a.next_due_date },
  })));
}

/** One line for whoever looks after compliance in this ITI; without such a person, for those of the whole organization. */
async function queueComplianceDigest(tx: Tx, config: Config, rule: Rule): Promise<number> {
  const open = await complianceReminders(tx, config, rule.organization_id, [rule.institute_id]);
  if (open.length === 0) return 0;
  const members = await tx.selectFrom('memberships as m').innerJoin('users as u', 'u.id', 'm.user_id').select(['u.id', 'u.email', 'u.mobile', 'm.institute_id'])
    .where('m.organization_id', '=', rule.organization_id).where('m.status', '=', 'ACTIVE').where('u.status', '=', 'ACTIVE')
    .where((eb) => eb.or([eb('m.institute_id', 'is', null), eb('m.institute_id', '=', rule.institute_id)])).execute();
  const inCharge: typeof members = [];
  for (const m of members) {
    if (inCharge.some((p) => p.id === m.id)) continue;
    if ((await loadAccess(tx, Number(m.id), rule.organization_id, rule.institute_id)).permissions.has('compliance.manage')) inCharge.push(m);
  }
  const own = inCharge.filter((m) => m.institute_id !== null);
  const urgent = open.filter((r) => r.urgent).length;
  return queue(tx, rule, 'COMPLIANCE_DIGEST', (own.length > 0 ? own : inCharge).map((m) => ({
    reference: Number(m.id), recipient: rule.channel === 'EMAIL' ? m.email : m.mobile, payload: { urgent, others: open.length - urgent },
  })));
}
