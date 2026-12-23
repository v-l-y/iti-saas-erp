import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { loadAccess, requireUser } from '../auth/context.js';
import type { Config } from '../config.js';
import { indianDate, indianDateOf } from '../dates.js';
import { complianceReminders } from '../services/compliance.js';
import { centsToMoney, moneyToCents } from '../services/fees.js';
import { orgParams } from './params.js';

export function registerDashboardRoutes(app: FastifyInstance, config: Config): void {
  /**
   * One row per institute the person can see. A figure is null when the person lacks the permission for it there, so
   * a total covers exactly the rows that are shown.
   */
  app.get('/orgs/:orgId/dashboard', async (request) => {
    const user = requireUser(request);
    const { orgId } = orgParams.parse(request.params);
    const access = await loadAccess(app.db, user.id, orgId, null);
    let q = app.db.selectFrom('institutes').select(['id', 'official_name', 'short_name', 'mis_code']).where('organization_id', '=', orgId).where('status', '=', 'ACTIVE').orderBy('official_name');
    if (access.instituteIds) q = q.where('id', 'in', access.instituteIds);
    const all = await q.execute();
    // Someone with an organization-wide role can hold a further role in one ITI, so every ITI is looked at by itself.
    const permissions = new Map<number, Set<string>>();
    for (const inst of all) permissions.set(Number(inst.id), (await loadAccess(app.db, user.id, orgId, Number(inst.id))).permissions);
    const institutes = all.filter((i) => permissions.get(Number(i.id))!.has('institute.view'));
    const allowed = (permission: string) => institutes.map((i) => Number(i.id)).filter((i) => permissions.get(i)!.has(permission));

    const today = indianDate();
    const month = `${today.slice(0, 7)}-01`;
    const db = app.db;
    // A list that cannot match keeps the queries below simple when nothing is allowed.
    const inOr = (ids: number[]) => (ids.length > 0 ? ids : [0]);
    const training = allowed('admission.view');
    const fees = allowed('fees.view');
    const attendance = allowed('training.view');
    const compliance = allowed('compliance.view');

    const [seats, trainees, applications, balances, collected, marks, reminders] = await Promise.all([
      db.selectFrom('trade_units').select(['institute_id']).select(({ fn }) => fn.sum<string>('sanctioned_seats').as('n')).where('institute_id', 'in', inOr(training)).where('status', '=', 'ACTIVE').groupBy('institute_id').execute(),
      db.selectFrom('enrollments').select(['institute_id', 'status']).select(({ fn }) => fn.countAll<string>().as('n')).where('institute_id', 'in', inOr(training)).where('status', 'in', ['PROVISIONAL', 'ACTIVE']).groupBy(['institute_id', 'status']).execute(),
      db.selectFrom('admissions').select('institute_id').select(({ fn }) => fn.countAll<string>().as('n')).where('institute_id', 'in', inOr(training)).where('status', 'in', ['SUBMITTED', 'UNDER_REVIEW']).groupBy('institute_id').execute(),
      db.selectFrom('v_fee_account_balances').select('institute_id').select(({ fn }) => fn.sum<string>('balance').as('due')).where('institute_id', 'in', inOr(fees)).where('balance', '>', '0').groupBy('institute_id').execute(),
      db.selectFrom('fee_payments').select('institute_id')
        .select(({ fn }) => fn.sum<string>('amount').as('month'))
        .select(sql<string>`SUM(CASE WHEN ${indianDateOf('payment_date')} = ${today} THEN amount ELSE 0 END)`.as('today'))
        .where('institute_id', 'in', inOr(fees)).where('status', '=', 'POSTED').where(indianDateOf('payment_date'), '>=', month).where(indianDateOf('payment_date'), '<=', today).groupBy('institute_id').execute(),
      db.selectFrom('trainee_attendance').select('institute_id')
        .select(({ fn }) => fn.countAll<string>().as('n'))
        .select(sql<string>`SUM(CASE status WHEN 'PRESENT' THEN 1 WHEN 'OJT_PRESENT' THEN 1 WHEN 'HALF_DAY' THEN 0.5 ELSE 0 END)`.as('present'))
        .where('institute_id', 'in', inOr(attendance)).where('attendance_date', '=', today).groupBy('institute_id').execute(),
      complianceReminders(db, config, orgId, compliance),
    ]);

    const of = <T extends { institute_id: number }>(rows: T[], instId: number) => rows.find((r) => Number(r.institute_id) === instId);
    const rows = institutes.map((inst) => {
      const i = Number(inst.id);
      const can = (list: number[]) => list.includes(i);
      const enrolled = (status: string) => Number(trainees.find((r) => Number(r.institute_id) === i && r.status === status)?.n ?? 0);
      const today_ = of(marks, i);
      const own = reminders.filter((r) => r.institute_id === i);
      return {
        institute_id: i,
        name: inst.short_name ?? inst.official_name,
        mis_code: inst.mis_code,
        sanctioned_seats: can(training) ? Number(of(seats, i)?.n ?? 0) : null,
        trainees: can(training) ? enrolled('PROVISIONAL') + enrolled('ACTIVE') : null,
        without_prn: can(training) ? enrolled('PROVISIONAL') : null,
        applications_open: can(training) ? Number(of(applications, i)?.n ?? 0) : null,
        fee_outstanding: can(fees) ? centsToMoney(moneyToCents(of(balances, i)?.due ?? 0)) : null,
        collected_today: can(fees) ? centsToMoney(moneyToCents(of(collected, i)?.today ?? 0)) : null,
        collected_this_month: can(fees) ? centsToMoney(moneyToCents(of(collected, i)?.month ?? 0)) : null,
        attendance_marked: can(attendance) ? Number(today_?.n ?? 0) : null,
        attendance_present: can(attendance) ? Number(today_?.present ?? 0) : null,
        compliance_urgent: can(compliance) ? own.filter((r) => r.urgent).length : null,
        compliance_open: can(compliance) ? own.length : null,
      };
    });

    type Row = (typeof rows)[number];
    const counts = ['sanctioned_seats', 'trainees', 'without_prn', 'applications_open', 'attendance_marked', 'attendance_present', 'compliance_urgent', 'compliance_open'] as const satisfies readonly (keyof Row)[];
    const amounts = ['fee_outstanding', 'collected_today', 'collected_this_month'] as const satisfies readonly (keyof Row)[];
    const known = <K extends keyof Row>(key: K) => rows.map((r) => r[key]).filter((v) => v !== null);
    const totals = {
      ...Object.fromEntries(counts.map((k) => [k, known(k).length > 0 ? known(k).reduce<number>((a, b) => a + Number(b), 0) : null])),
      ...Object.fromEntries(amounts.map((k) => [k, known(k).length > 0 ? centsToMoney(known(k).reduce<number>((a, b) => a + moneyToCents(b as string), 0)) : null])),
    } as Record<(typeof counts)[number], number | null> & Record<(typeof amounts)[number], string | null>;
    return { date: today, institutes: rows, totals };
  });
}
