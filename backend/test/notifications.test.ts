import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { indianDate } from '../src/dates.js';
import { renderMessage } from '../src/services/notifications.js';
import { processOutbox } from '../src/workers/outbox.js';
import { runReminders } from '../src/workers/reminders.js';
import { code, makeTraining } from './class.js';
import { auth, makeWorld, testConfig } from './helpers.js';

const config = testConfig();
let w: Awaited<ReturnType<typeof makeWorld>>;
let t: Awaited<ReturnType<typeof makeTraining>>;
let app: FastifyInstance;
beforeAll(async () => {
  w = await makeWorld();
  t = await makeTraining(w);
  app = w.app;
});
afterAll(async () => { await app.close(); });

/** Noon and night in India, a number of days from today. */
const at = (days: number, hour = 12) => new Date(Date.parse(`${indianDate()}T00:00:00+05:30`) + (days * 24 + hour) * 3_600_000);
const put = (base: string, token: string, rule: string, body: object) => app.inject({ method: 'PUT', url: `${base}/notifications/rules/${rule}`, headers: auth(token), payload: body });
const RULE = { is_enabled: true, channel: 'SMS', language: 'en', every_days: 15 };

/** A class in which every trainee owes 15000. */
async function owingClass() {
  const c = await t.makeClass(0);
  const { feeHeadId } = await t.ok('POST', `/orgs/${c.orgId}/fee-heads`, c.admin, { head_code: 'TUITION', head_name: 'Tuition fee' });
  const { feeStructureId } = await t.ok('POST', `/orgs/${c.orgId}/fee-structures`, c.admin, { institute_id: c.instId, cts_trade_id: w.m.trade2y, structure_code: 'S1', structure_name: 'Structure', effective_from: '2025-08-01', items: [{ fee_head_id: feeHeadId, course_year: 1, amount: 15000 }] });
  await t.ok('POST', `/orgs/${c.orgId}/fee-structures/${feeStructureId}/activate`, c.admin);
  return c;
}

describe('automatic messages', () => {
  it('reminds trainees who owe fees, only when switched on, by day, and not again too early', async () => {
    const c = await owingClass();
    const { enrollmentIds } = await c.enroll(2);
    const own = () => app.db.selectFrom('notification_outbox').selectAll().where('institute_id', '=', c.instId).where('template_code', '=', 'FEE_DUE').orderBy('id').execute();
    await runReminders(app.db, config, at(0));
    expect(await own()).toHaveLength(0);

    expect((await put(c.base, c.accountant, 'FEE_DUE', RULE)).statusCode).toBe(403);
    const unset = await buildApp({ ...config, OUTBOX_DRY_RUN: 'false' });
    expect(code(await unset.inject({ method: 'PUT', url: `${c.base}/notifications/rules/FEE_DUE`, headers: auth(c.principal), payload: RULE }))).toBe('CHANNEL_NOT_CONFIGURED');
    await unset.close();
    expect((await put(c.base, c.principal, 'FEE_DUE', { ...RULE, every_days: 1 })).statusCode).toBe(422);
    expect((await put(c.base, c.principal, 'FEE_DUE', RULE)).statusCode).toBe(200);

    // One trainee agreed on a later date.
    const account = await app.db.selectFrom('student_fee_accounts').select('id').where('institute_id', '=', c.instId).where('enrollment_id', '=', enrollmentIds[1]!).executeTakeFirstOrThrow();
    await app.db.updateTable('student_fee_accounts').set({ next_due_date: indianDate(at(20)) }).where('id', '=', account.id).execute();

    await runReminders(app.db, config, at(0, 3));
    expect(await own()).toHaveLength(0);
    await runReminders(app.db, config, at(0));
    await runReminders(app.db, config, at(0, 13));
    await runReminders(app.db, config, at(1));
    const [message, ...rest] = await own();
    expect(rest).toHaveLength(0);
    expect(message!.recipient).toMatch(/^9\d{9}$/);
    const payload = typeof message!.payload === 'string' ? JSON.parse(message!.payload) : message!.payload;
    const text = async (language: string) => (await renderMessage(app.db, config, { ...message!, payload: { ...payload, language } })).text;
    expect(await text('en')).toMatch(/Dear Trainee 0 .*, your fee of Rs\. 15000\.00 is due\. Please/);
    expect(await text('hi')).toContain('रु. 15000.00 फीस बकाया है।');

    // After 15 days, and past the agreed date of the other trainee, both hear again.
    await app.db.updateTable('notification_outbox').set({ created_at: at(-15) }).where('id', '=', message!.id).execute();
    await runReminders(app.db, config, at(21));
    expect(await own()).toHaveLength(3);
  });

  it('sends the compliance digest to the Principal, not to everybody', async () => {
    const c = await t.makeClass(0);
    await put(c.base, c.principal, 'COMPLIANCE_DIGEST', { is_enabled: true, channel: 'EMAIL', language: 'hi', every_days: 7 });
    await runReminders(app.db, config, at(0));
    const rows = await app.db.selectFrom('notification_outbox').select(['recipient', 'payload']).where('institute_id', '=', c.instId).where('template_code', '=', 'COMPLIANCE_DIGEST').execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.recipient).toMatch(/^principal-/);
    // The unit without an instructor is urgent; the missing affiliation date is not.
    expect(typeof rows[0]!.payload === 'string' ? JSON.parse(rows[0]!.payload) : rows[0]!.payload).toMatchObject({ urgent: 1, others: 1 });
  });

  it('shows the messages without full contact data and tries a failed one again', async () => {
    const c = await owingClass();
    await c.enroll(1);
    await put(c.base, c.principal, 'FEE_DUE', RULE);
    await runReminders(app.db, config, at(0));
    const list = async () => (await app.inject({ method: 'GET', url: `${c.base}/notifications`, headers: auth(c.principal) })).json();
    const [first] = (await list()).messages;
    expect(first.recipient).toMatch(/^\*{6}\d{4}$/);
    expect((await list()).rules).toMatchObject([{ rule_code: 'FEE_DUE', is_enabled: true, every_days: 15 }, { rule_code: 'COMPLIANCE_DIGEST', is_enabled: false }]);
    const retry = () => app.inject({ method: 'POST', url: `${c.base}/notifications/messages/${first.id}/retry`, headers: auth(c.principal) });
    expect(code(await retry())).toBe('INVALID_STATUS');
    await app.db.updateTable('notification_outbox').set({ status: 'FAILED', attempts: 5, last_error: 'SMS gateway returned HTTP 500' }).where('id', '=', first.id).execute();
    expect((await retry()).statusCode).toBe(200);
    while ((await processOutbox(app.db, config)).claimed > 0);
    expect((await list()).messages[0]).toMatchObject({ status: 'SENT', last_error: null });
  });
});

describe('dashboard', () => {
  it('adds up the ITIs of an organization and hides what a person may not see', async () => {
    const c = await owingClass();
    const { enrollmentIds } = await c.enroll(2);
    const second = await w.addInstitute(c.orgId, c.admin);
    const get = (token: string) => t.ok('GET', `/orgs/${c.orgId}/dashboard`, token);
    const account = await app.db.selectFrom('student_fee_accounts').select('id').where('institute_id', '=', c.instId).where('enrollment_id', '=', enrollmentIds[0]!).executeTakeFirstOrThrow();
    const pay = await app.inject({ method: 'POST', url: `${c.base}/fee-payments`, headers: { ...auth(c.accountant), 'idempotency-key': 'dash-1' }, payload: { student_fee_account_id: Number(account.id), amount: 5000, payment_method: 'UPI', reference_number: 'UPI-1' } });
    expect(pay.statusCode, pay.body).toBe(201);

    const all = await get(c.admin);
    expect(all.institutes.map((i: { institute_id: number }) => i.institute_id).sort()).toEqual([c.instId, second].sort());
    expect(all.totals).toMatchObject({ sanctioned_seats: 20, trainees: 2, without_prn: 2, fee_outstanding: '25000.00', collected_today: '5000.00', collected_this_month: '5000.00', attendance_marked: 0 });
    const instructor = await get(c.instructor);
    expect(instructor.institutes).toHaveLength(1);
    expect(instructor.institutes[0]).toMatchObject({ trainees: 2, fee_outstanding: null, compliance_open: null });
    expect(instructor.totals).toMatchObject({ fee_outstanding: null });
    const other = await w.onboard('TRIAL');
    expect((await w.inject('GET', `/orgs/${c.orgId}/dashboard`, other.token)).statusCode).toBe(403);
  });
});
