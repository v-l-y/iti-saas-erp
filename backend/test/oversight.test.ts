import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { code, makeTraining } from './class.js';
import { makeWorld, uniq } from './helpers.js';

let w: Awaited<ReturnType<typeof makeWorld>>;
let app: FastifyInstance;
let training: Awaited<ReturnType<typeof makeTraining>>;
beforeAll(async () => {
  w = await makeWorld();
  app = w.app;
  training = await makeTraining(w);
});
afterAll(async () => { await app.close(); });

describe('audit trail', () => {
  it('shows who changed what, and to an institute role only its own institute', async () => {
    const c = await training.makeClass(1);
    const second = await w.addInstitute(c.orgId, c.admin);
    const student = (await training.ok('GET', `/orgs/${c.orgId}/students`, c.admin)).students[0];
    await training.ok('PATCH', `/orgs/${c.orgId}/students/${student.id}`, c.admin, { village_city: 'Gaya' });

    const url = `/orgs/${c.orgId}/audit-logs`;
    const { entries } = await training.ok('GET', `${url}?entity_type=student&entity_id=${student.id}`, c.admin);
    expect(entries.map((e: { action: string }) => e.action)).toEqual(['STUDENT_UPDATED', 'STUDENT_CREATED']);
    expect(entries[0]).toMatchObject({ user_name: 'Org Admin', outcome: 'SUCCESS', old_data: { village_city: 'Patna' }, new_data: { village_city: 'Gaya' } });
    expect((await training.ok('GET', `${url}?q=student%20updated`, c.admin)).total).toBe(1);
    expect((await training.ok('GET', `${url}?date_to=2020-01-01`, c.admin)).total).toBe(0);

    const all = await training.ok('GET', `${url}?limit=200`, c.admin);
    const own = await training.ok('GET', `${url}?limit=200`, c.principal);
    expect(all.entries.some((e: { institute_id: number | null }) => e.institute_id === second)).toBe(true);
    expect(new Set(own.entries.map((e: { institute_id: number }) => e.institute_id))).toEqual(new Set([c.instId]));

    for (const token of [c.accountant, c.instructor]) expect((await w.inject('GET', url, token)).statusCode).toBe(403);
    expect((await w.inject('GET', `${url}?institute_id=${second}`, c.principal)).statusCode).toBe(403);
    const denied = await training.ok('GET', `${url}?outcome=DENIED&institute_id=${c.instId}`, c.admin);
    expect(denied.total).toBe(0); // the refusals above were for the organization, not for this institute
    expect((await training.ok('GET', `${url}?outcome=DENIED`, c.admin)).total).toBeGreaterThan(0);
    const other = await w.onboard('TRIAL');
    expect((await w.inject('GET', url, other.token)).statusCode).toBe(403);
  });
});

describe('fee reports of several institutes', () => {
  it('opens one institute for the organization administrator and hides the others from an institute role', async () => {
    const c = await training.makeClass(1);
    const second = await w.addInstitute(c.orgId, c.admin);
    const clerk = (await w.inviteAndAccept(c.orgId, c.admin, 'CLERK', c.instId)).token;
    const elsewhere = (await w.inviteAndAccept(c.orgId, c.admin, 'ACCOUNTANT', second)).token;
    // A paid collection in the first institute.
    const { accountId } = await feeAccount(c);
    const paid = await w.inject('POST', `${c.base}/fee-payments`, c.accountant, { student_fee_account_id: accountId, amount: 100, payment_method: 'UPI', reference_number: `U${uniq()}`, payer_name: 'Father', idempotency_key: uniq() });
    expect(paid.statusCode, paid.body).toBe(201);

    for (const report of ['head-wise-collection', 'waiver-refund-register']) {
      const url = `/orgs/${c.orgId}/fee-reports/${report}`;
      for (const token of [c.admin, c.principal, c.accountant]) expect((await w.inject('GET', `${url}?institute_id=${c.instId}`, token)).statusCode).toBe(200);
      expect((await w.inject('GET', url, clerk)).statusCode).toBe(403);
      expect((await w.inject('GET', `${url}?institute_id=${c.instId}`, elsewhere)).statusCode).toBe(403);
    }
    const total = async (token: string) => (await training.ok('GET', `/orgs/${c.orgId}/fee-reports/head-wise-collection`, token)).totalCollected;
    expect(await total(c.admin)).toBe('100.00');
    expect(await total(c.accountant)).toBe('100.00');
    expect(await total(elsewhere)).toBe('0.00');
  });

  async function feeAccount(c: Awaited<ReturnType<typeof training.makeClass>>) {
    const { feeHeadId } = await training.ok('POST', `/orgs/${c.orgId}/fee-heads`, c.admin, { head_code: `H${uniq()}`, head_name: 'Tuition' });
    const { feeStructureId } = await training.ok('POST', `${c.base}/fee-structures`, c.admin, {
      cts_trade_id: w.m.trade2y, structure_code: `S${uniq()}`, structure_name: 'Two years', effective_from: '2025-01-01', items: [{ fee_head_id: feeHeadId, course_year: 1, amount: 500 }],
    });
    await training.ok('POST', `${c.base}/fee-structures/${feeStructureId}/activate`, c.admin);
    const { feeAccountId } = await training.ok('POST', `${c.base}/fee-accounts`, c.admin, { enrollment_id: c.enrollmentIds[0] });
    return { accountId: feeAccountId as number };
  }
});

describe('SIDH trainee list', () => {
  it('uses the values of Annexure-II and names what SIDH would refuse', async () => {
    const c = await training.makeClass(1);
    const url = `${c.base}/sidh-trainees`;
    const { trainees } = await training.ok('GET', url, c.admin);
    expect(trainees).toHaveLength(1);
    expect(trainees[0].record).toMatchObject({
      UIDNumber: '', DateOfBirth: '2007-01-15', Gender: 'Male', Category: 'General', HighestQualification: '10th', Trade: 'Electrician', Shift: '1', Unit: '1',
      AdmissionDate: '2025-08-20', IsTraineeDualMode: 'No', PersonwithDisability: 'No', PWDcategory: '', EconomicWeakerSection: 'No', TraineeType: 'Trainee',
    });
    // The test name holds digits; registration number and email were never entered.
    expect(trainees[0].problems).toEqual([
      { field: 'StateRegNumber', problem: 'MISSING' }, { field: 'TraineeName', problem: 'CHARACTERS' }, { field: 'EmailID', problem: 'MISSING' },
    ]);
    await training.ok('POST', `${c.base}/enrollments/${c.enrollmentIds[0]}/verification`, c.admin, { method: 'AADHAAR', status: 'VERIFIED', prn_issued: `PRN${uniq()}`, consent_collected_at: '2025-09-05T10:00:00Z' });
    expect((await training.ok('GET', url, c.admin)).trainees).toHaveLength(0);
    expect((await training.ok('GET', `${url}?without_prn=false&batch_id=${c.batchId}`, c.admin)).trainees).toHaveLength(1);
    expect((await w.inject('GET', url, c.instructor)).statusCode).toBe(403);
  });
});

describe('calendar', () => {
  it('shows official dates to every ITI and keeps holidays out of the working days', async () => {
    const c = await training.makeClass(1);
    const event = { academic_intake_id: training.intakeId, event_type: 'HOLIDAY', title: 'Chhath Puja', start_date: '2025-10-27', end_date: '2025-10-28', source_order_reference: 'State list 2025' };
    expect((await w.inject('POST', '/platform/calendar-events', c.admin, event)).statusCode).toBe(403);
    expect(code(await w.inject('POST', '/platform/calendar-events', w.platformToken, { ...event, end_date: '2025-10-01' }))).toBe('INVALID_DATE_RANGE');
    const { eventId } = await training.ok('POST', '/platform/calendar-events', w.platformToken, event);

    const { dates } = await training.ok('GET', '/masters/calendar?from=2025-10-01&to=2025-10-31', c.instructor);
    expect(dates).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'ADMISSION_END', start_date: '2025-10-15' }),
      expect.objectContaining({ kind: 'HOLIDAY', title: 'Chhath Puja', start_date: '2025-10-27', end_date: '2025-10-28' }),
    ]));

    await training.ok('POST', `${c.year}/days/fill`, c.instructor, { from_date: '2025-10-25', to_date: '2025-10-29' });
    const { days } = await training.ok('GET', `${c.year}/days`, c.instructor);
    const of = (date: string) => days.find((d: { work_date: string }) => d.work_date === date);
    expect(of('2025-10-26')).toMatchObject({ day_type: 'HOLIDAY', remarks: 'Weekly off' });
    expect(of('2025-10-27')).toMatchObject({ day_type: 'HOLIDAY', remarks: 'Chhath Puja' });
    expect(of('2025-10-28').day_type).toBe('HOLIDAY');
    expect(of('2025-10-29').day_type).toBe('WORKING');

    await training.ok('PUT', `/platform/calendar-events/${eventId}`, w.platformToken, { ...event, title: 'Chhath', end_date: null });
    expect((await training.ok('GET', '/platform/calendar-events', w.platformToken)).events.find((e: { id: number }) => e.id === eventId)).toMatchObject({ title: 'Chhath', end_date: null });
    await training.ok('DELETE', `/platform/calendar-events/${eventId}`, w.platformToken);
    expect((await w.inject('DELETE', `/platform/calendar-events/${eventId}`, w.platformToken)).statusCode).toBe(404);
  });
});
