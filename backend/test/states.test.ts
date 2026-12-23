import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { code, makeTraining } from './class.js';
import { makeWorld, uniq } from './helpers.js';

type World = Awaited<ReturnType<typeof makeWorld>>;
let w: World;
let app: FastifyInstance;
beforeAll(async () => {
  w = await makeWorld();
  app = w.app;
});
afterAll(async () => { await app.close(); });

const stateId = async (stateCode: string) => Number((await app.db.selectFrom('states').select('id').where('code', '=', stateCode).executeTakeFirstOrThrow()).id);

/** The same helpers, with institutes and students in another State. */
async function inState(stateCode: string) {
  const id = await stateId(stateCode);
  const district = await app.db.selectFrom('districts').select('id').where('state_id', '=', id).orderBy('id').executeTakeFirstOrThrow();
  const world: World = { ...w, m: { ...w.m, stateId: id, districtId: Number(district.id) } };
  world.addInstitute = async (orgId, token) => {
    const res = await w.inject('POST', `/orgs/${orgId}/institutes`, token, { ...w.institutePayload(), state_id: id, district_id: Number(district.id) });
    if (res.statusCode !== 201) throw new Error(res.body);
    return res.json().instituteId as number;
  };
  return { id, districtId: Number(district.id), t: await makeTraining(world) };
}
type There = Awaited<ReturnType<typeof inState>>;
type Class = Awaited<ReturnType<There['t']['makeClass']>>;

let mobile = 700000;
async function applicant(s: There, c: Class, extra: object = {}) {
  const { studentId } = await s.t.ok('POST', `/orgs/${c.orgId}/students`, c.admin, {
    home_institute_id: c.instId, full_name: `Applicant ${uniq()}`, father_name: 'Father Name', mother_name: 'Mother Name', date_of_birth: '2007-01-15', gender: 'FEMALE',
    reservation_category_id: s.t.categoryId, sidh_highest_qualification: '10TH', mobile: `8${100000000 + mobile++}`, address_line: 'Main Road', village_city: 'Town',
    district_id: s.districtId, state_id: s.id, pin_code: '110001', ...extra,
  });
  return studentId as number;
}
const admit = (s: There, c: Class, studentId: number, extra: object = {}) => w.inject('POST', `${c.base}/admissions`, c.admin, {
  student_id: studentId, batch_id: c.batchId, application_date: '2025-08-20', admission_mode: 'MERIT', seat_category_id: s.t.categoryId, ...extra,
});
async function submitted(s: There, c: Class, studentId: number, extra: object = {}) {
  const res = await admit(s, c, studentId, extra);
  expect(res.statusCode, res.body).toBe(201);
  const url = `${c.base}/admissions/${res.json().admissionId}`;
  await s.t.ok('POST', `${url}/submit`, c.admin);
  return url;
}
const approve = (c: Class, url: string, extra: object = {}) => w.inject('POST', `${url}/approve`, c.admin, { admission_date: '2025-08-20', missing_documents_reason: 'Originals seen', ...extra });

describe('an ITI outside Bihar', () => {
  it('can be opened in every State and Union Territory', async () => {
    const { states } = (await w.inject('GET', '/platform/states', w.platformToken)).json() as { states: { id: number; code: string; districts: number }[] };
    expect(states).toHaveLength(36);
    for (const s of states) {
      expect(s.districts, s.code).toBeGreaterThan(0);
      const { categories } = (await w.inject('GET', `/masters/reservation-categories?state_id=${s.id}`, w.platformToken)).json() as { categories: { code: string }[] };
      expect(categories.map((c) => c.code), s.code).toEqual(expect.arrayContaining(['UR', 'EWS', 'SC', 'ST']));
    }
  });

  it('takes a student from the application to the PRN in each of the 36', async () => {
    const { states } = (await w.inject('GET', '/platform/states', w.platformToken)).json() as { states: { code: string }[] };
    for (const { code: stateCode } of states) {
      const s = await inState(stateCode);
      const c = await s.t.makeClass(0);
      const own = await app.db.selectFrom('reservation_categories').select('id').where('state_id', '=', s.id).where('code', '=', 'SC').executeTakeFirstOrThrow();
      const studentId = await applicant(s, c, { reservation_category_id: Number(own.id), domicile_state_id: s.id });
      const url = await submitted(s, c, studentId, { seat_category_id: Number(own.id), medical_fit_on: '2025-08-20' });
      const approved = await approve(c, url);
      expect(approved.statusCode, `${stateCode}: ${approved.body}`).toBe(200);
      const { enrollmentId } = await s.t.ok('POST', `${c.base}/enrollments`, c.admin, { admission_id: Number(url.split('/').pop()) });
      await s.t.ok('POST', `${c.base}/enrollments/${enrollmentId}/verification`, c.admin, { method: 'AADHAAR', status: 'VERIFIED', consent_collected_at: '2025-09-01', prn_issued: `PRN${stateCode}${uniq()}` });
      const done = await app.db.selectFrom('enrollments').select('status').where('id', '=', enrollmentId).executeTakeFirstOrThrow();
      expect(done.status, stateCode).toBe('ACTIVE');
    }
  }, 120_000);

  it('admits by the rounds of its own counselling, never by ITICAT, and is refused nothing where no rule is known', async () => {
    const up = await inState('UP');
    expect((await w.inject('GET', `/masters/admission-policy?state_id=${up.id}`, w.platformToken)).json()).toMatchObject({ state: { code: 'UP' }, policy: null });
    const c = await up.t.makeClass(0);
    const studentId = await applicant(up, c);
    const refused = async (extra: object) => code(await admit(up, c, studentId, extra));
    expect(await refused({ admission_mode: 'ITICAT', iticat_roll_number: 'R1', seat_pool: 'OPEN', counselling_round: 'ONLINE' })).toBe('ITICAT_ONLY_BIHAR');
    expect(await refused({ admission_mode: 'COUNSELLING', seat_pool: 'STATE' })).toBe('COUNSELLING_DETAILS_REQUIRED');
    // No domicile state, no medical date: nothing known asks for them.
    const url = await submitted(up, c, studentId, { admission_mode: 'COUNSELLING', seat_pool: 'OTHER_STATE', counselling_round: 'ROUND_4' });
    // An edit cannot turn it into an ITICAT admission either.
    const other = await admit(up, c, await applicant(up, c));
    expect(code(await w.inject('PATCH', `${c.base}/admissions/${other.json().admissionId}`, c.admin, { admission_mode: 'ITICAT', iticat_roll_number: 'R2', seat_pool: 'OPEN', counselling_round: 'ONLINE' }))).toBe('ITICAT_ONLY_BIHAR');
    const done = await approve(c, url);
    expect(done.statusCode, done.body).toBe(200);
  });

  it('follows the medical rule and the DST age of Delhi', async () => {
    const dl = await inState('DL');
    const c = await dl.t.makeClass(0, 'DST');
    expect(code(await approve(c, await submitted(dl, c, await applicant(dl, c))))).toBe('MEDICAL_FITNESS_REQUIRED');
    // 17 years old on the cut-off date: old enough for the trade, not for a DST unit in Delhi.
    const young = await applicant(dl, c, { date_of_birth: '2008-01-15' });
    const created = await admit(dl, c, young);
    const result = created.statusCode === 201 ? await w.inject('POST', `${c.base}/admissions/${created.json().admissionId}/submit`, c.admin) : created;
    expect(result.statusCode).toBe(422);
    expect(result.body).toMatch(/18/);
  });

  it('checks the category against the rules of the year, and a quota without a percentage is still allowed', async () => {
    const dl = await inState('DL');
    const c = await dl.t.makeClass(0);
    const sc = await app.db.selectFrom('reservation_categories').select('id').where('state_id', '=', dl.id).where('code', '=', 'SC').executeTakeFirstOrThrow();
    const { quotas } = (await w.inject('GET', `/masters/horizontal-quotas?state_id=${dl.id}`, c.admin)).json() as { quotas: { id: number; is_disability: boolean }[] };
    const quota = quotas.find((q) => q.is_disability)!;
    await app.db.insertInto('state_reservation_rules').values({ state_id: dl.id, admission_year: 2025, reservation_category_id: dl.t.categoryId, percentage: '100.00', source_reference: 'Test' }).execute();
    try {
      const studentId = await applicant(dl, c);
      expect(code(await admit(dl, c, studentId, { seat_category_id: Number(sc.id) }))).toBe('RESERVATION_RULE_MISMATCH');
      const url = await submitted(dl, c, studentId, { horizontal_quota_id: quota.id });
      expect((await w.inject('GET', url, c.admin)).json().documents).toContainEqual(expect.objectContaining({ doc_type: 'PWD', required: true }));
    } finally {
      await app.db.deleteFrom('state_reservation_rules').where('state_id', '=', dl.id).where('admission_year', '=', 2025).execute();
    }
  });

  it('asks for the residence certificate in Goa', async () => {
    const ga = await inState('GA');
    const c = await ga.t.makeClass(0);
    const url = await submitted(ga, c, await applicant(ga, c), { medical_fit_on: '2025-08-20' });
    const refused = await approve(c, url, { missing_documents_reason: undefined });
    expect(refused.statusCode).toBe(422);
    expect(refused.body).toContain('RESIDENCE');
  });

  it('keeps the caution money of a Delhi government ITI until completion', async () => {
    const dl = await inState('DL');
    const c = await dl.t.makeClass(0);
    const head = async (head_code: string, is_refundable: boolean) => (await dl.t.ok('POST', `/orgs/${c.orgId}/fee-heads`, c.admin, { head_code, head_name: `Head ${head_code}`, is_refundable })).feeHeadId as number;
    const items = [{ fee_head_id: await head('TUITION', false), course_year: 1, amount: 1000 }, { fee_head_id: await head('CAUTION', true), course_year: 1, amount: 500 }];
    const { feeStructureId } = await dl.t.ok('POST', `/orgs/${c.orgId}/fee-structures`, c.admin, { institute_id: c.instId, cts_trade_id: w.m.trade2y, structure_code: 'S1', structure_name: 'Structure', effective_from: '2025-08-01', items });
    await dl.t.ok('POST', `/orgs/${c.orgId}/fee-structures/${feeStructureId}/activate`, c.admin);
    await c.enroll(1);
    const account = await app.db.selectFrom('student_fee_accounts').select('id').where('institute_id', '=', c.instId).executeTakeFirstOrThrow();
    await dl.t.ok('POST', `${c.base}/fee-payments`, c.accountant, { student_fee_account_id: Number(account.id), amount: 1500, payment_method: 'UPI', reference_number: `U${uniq()}`, idempotency_key: `states-${uniq()}` });
    await dl.t.ok('POST', `${c.base}/enrollments/${c.enrollmentIds[0]}/withdraw`, c.admin, { reason: 'Moved away' });
    const settlement = async () => (await dl.t.ok('GET', `${c.base}/fee-accounts/${account.id}/settlement`, c.accountant)).settlement;
    const kept = await settlement();
    expect(kept.rule).toBe('NOT_REFUNDABLE');
    expect(Number(kept.refund_amount)).toBe(0);
    await app.db.updateTable('enrollments').set({ status: 'COMPLETED', confirmed_at: new Date(), prn: `PRN${uniq()}` }).where('id', '=', c.enrollmentIds[0]!).execute();
    expect((await settlement()).rule).toBe('REFUNDABLE_HEADS');
  });
});

describe('rules of a State', () => {
  it('are entered by the platform team only', async () => {
    const id = await stateId('KL');
    const { token } = await w.onboard('TRIAL');
    const policy = {
      authority_name: 'Test authority', portal_url: 'https://example.in', counselling_name: null, domicile_rule: 'CERTIFICATE', medical_rule: 'ALL_ITI',
      dst_min_age_years: null, caution_money_rule: 'NOT_SET', notes: null, source_reference: 'Test prospectus',
    };
    const url = `/platform/states/${id}/policy`;
    expect((await w.inject('PUT', url, token, policy)).statusCode).toBe(403);
    expect((await w.inject('GET', '/platform/states', token)).statusCode).toBe(403);
    expect((await w.inject('PUT', url, w.platformToken, { ...policy, portal_url: 'javascript:alert(1)' })).statusCode).toBe(422);
    try {
      expect((await w.inject('PUT', url, w.platformToken, policy)).statusCode).toBe(200);
      expect((await w.inject('PUT', url, w.platformToken, { ...policy, medical_rule: 'NOT_SET' })).statusCode).toBe(200);
      expect((await w.inject('GET', `/masters/admission-policy?state_id=${id}`, token)).json().policy).toMatchObject({ domicile_rule: 'CERTIFICATE', medical_rule: 'NOT_SET' });
    } finally {
      await app.db.deleteFrom('state_admission_policies').where('state_id', '=', id).execute();
    }
  });

  it('have categories, quotas and districts that can be added and renamed', async () => {
    const id = await stateId('KL');
    const P = w.platformToken;
    const add = (path: string, body: object, token = P) => w.inject('POST', `/platform/${path}`, token, { state_id: id, ...body });
    const { token } = await w.onboard('TRIAL');
    expect((await add('districts', { name: 'New Town' }, token)).statusCode).toBe(403);

    const category = await add('reservation-categories', { code: 'ezh', name: 'Ezhava', sidh_category: 'OBC' });
    expect(category.statusCode, category.body).toBe(201);
    expect((await add('reservation-categories', { code: 'EZH', name: 'Again', sidh_category: 'OBC' })).statusCode).toBe(409);
    expect((await w.inject('PATCH', `/platform/reservation-categories/${category.json().categoryId}`, P, { name: 'Ezhava, Thiyya' })).statusCode).toBe(200);

    const quota = await add('horizontal-quotas', { code: 'PWD', name: 'Persons with disability', is_disability: true });
    expect(quota.statusCode, quota.body).toBe(201);
    expect((await w.inject('PATCH', `/platform/horizontal-quotas/${quota.json().quotaId}`, P, { is_disability: false })).statusCode).toBe(200);

    const district = await add('districts', { name: 'New Town', lgd_code: 65000 });
    expect(district.statusCode, district.body).toBe(201);
    expect((await add('districts', { name: 'Other Town', lgd_code: 65000 })).statusCode).toBe(409);
    expect((await w.inject('PATCH', `/platform/districts/${district.json().districtId}`, P, { name: 'Newer Town' })).statusCode).toBe(200);
    expect((await w.inject('GET', `/masters/districts?state_id=${id}`, token)).json().districts).toContainEqual(expect.objectContaining({ name: 'Newer Town', lgd_code: 65000 }));
    await app.db.deleteFrom('districts').where('id', '=', district.json().districtId).execute();
  });

  it('can ask for more than DGT in one trade', async () => {
    const id = await stateId('KL');
    const url = `/platform/states/${id}/trade-exceptions/${w.m.trade2y}`;
    const P = w.platformToken;
    const body = { min_age_years: 16, min_qualification: null, science_required: false, source_reference: 'Test prospectus' };
    expect(code(await w.inject('PUT', url, P, { ...body, min_age_years: null }))).toBe('EMPTY_EXCEPTION');
    expect(code(await w.inject('PUT', `/platform/states/${id}/trade-exceptions/999999`, P, body))).toBe('UNKNOWN_TRADE');
    expect((await w.inject('PUT', url, P, body)).statusCode).toBe(200);
    expect((await w.inject('GET', `/platform/states/${id}/trade-exceptions`, P)).json().exceptions).toMatchObject([{ min_age_years: 16, science_required: false }]);
    expect((await w.inject('DELETE', url, P)).statusCode).toBe(204);
    expect((await w.inject('DELETE', url, P)).statusCode).toBe(404);
  });
});
