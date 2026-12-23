import { createServer } from 'node:net';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { STEP_UP_ROUTES } from '../src/auth/context.js';
import { currentStep, openSecret, sealSecret, totpCode } from '../src/auth/totp.js';
import { storeUpload } from '../src/services/files.js';
import { runRetention } from '../src/workers/retention.js';
import { code, makeTraining, PDF } from './class.js';
import { makeWorld, PASSWORD, testConfig, uniq } from './helpers.js';

let w: Awaited<ReturnType<typeof makeWorld>>;
let app: FastifyInstance;
beforeAll(async () => {
  w = await makeWorld();
  app = w.app;
});
afterAll(async () => { await app.close(); });

const fromBase32 = (text: string) => Buffer.from([...text].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('').match(/.{8}/g)!.map((b) => parseInt(b, 2)));

describe('two-step sign-in', () => {
  it('makes the codes of RFC 6238 and opens a secret only for its own user', () => {
    const secret = Buffer.from('12345678901234567890');
    expect([59, 1111111109, 20000000000].map((s) => totpCode(secret, currentStep(s * 1000)))).toEqual(['287082', '081804', '353130']);
    const sealed = sealSecret(secret, 'key-of-this-test', 7);
    expect(openSecret(sealed, 'key-of-this-test', 7)).toEqual(secret);
    expect(() => openSecret(sealed, 'key-of-this-test', 8)).toThrow();
  });

  it('asks for a code at sign-in once it is on, and takes each code once', async () => {
    const o = await w.onboard('TRIAL');
    const signIn = (extra: object = {}) => w.inject('POST', '/auth/login', null, { login: o.adminEmail, password: PASSWORD, ...extra });
    const post = (path: string, body: object) => w.inject('POST', `/auth/${path}`, o.token, body);
    expect(code(await post('mfa/setup', { password: 'wrong-pass-1' }))).toBe('WRONG_PASSWORD');
    const setup = (await post('mfa/setup', { password: PASSWORD })).json();
    expect(setup.uri).toContain(`secret=${setup.secret}`);
    const secret = fromBase32(setup.secret);
    const at = (offset: number) => totpCode(secret, currentStep() + offset);
    // Not on before a code was entered, so nobody locks themselves out with a wrong scan.
    expect((await signIn()).statusCode).toBe(200);
    expect(code(await post('mfa/enable', { code: totpCode(secret, currentStep() + 50) }))).toBe('MFA_CODE_WRONG');
    expect((await post('mfa/enable', { code: at(-1) })).statusCode).toBe(200);
    expect((await w.inject('GET', '/auth/me', o.token)).json().user.mfaEnabled).toBe(true);

    expect(code(await signIn())).toBe('MFA_REQUIRED');
    expect(code(await signIn({ code: at(-1) }))).toBe('MFA_CODE_WRONG');
    const now = at(0);
    const both = await Promise.all([signIn({ code: now }), signIn({ code: now })]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 401]);
    // The password alone still tells nobody else more than before.
    expect(code(await signIn({ password: 'wrong-pass-1' }))).toBe('INVALID_LOGIN');
    expect(code(await post('mfa/setup', { password: PASSWORD }))).toBe('MFA_ALREADY_ON');
    expect(code(await post('mfa/disable', { password: PASSWORD }))).toBe('MFA_REQUIRED');
    expect((await post('mfa/disable', { password: PASSWORD, code: at(1) })).statusCode).toBe(200);
    expect((await signIn()).statusCode).toBe(200);
  });
});

describe('password again for sensitive actions', () => {
  it('names only routes that exist', () => {
    for (const route of STEP_UP_ROUTES) {
      const [method, url] = route.split(' ') as ['GET', string];
      expect(app.hasRoute({ method, url }), route).toBe(true);
    }
  });

  it('is needed when it was entered long ago', async () => {
    const o = await w.onboard('TRIAL');
    const role = () => w.inject('POST', `/orgs/${o.orgId}/roles`, o.token, { code: `H_${uniq().toUpperCase().replace(/[^A-Z0-9]/g, '')}`, name: `Helper ${uniq()}`, scope: 'INSTITUTE', permissions: ['admission.view'] });
    expect((await role()).statusCode).toBe(201);
    await app.db.updateTable('auth_sessions').set({ step_up_until: sql<Date>`UTC_TIMESTAMP() - INTERVAL 1 SECOND` }).where('user_id', 'in', app.db.selectFrom('users').select('id').where('email', '=', o.adminEmail)).execute();
    expect(code(await role())).toBe('STEP_UP_REQUIRED');
    expect((await w.inject('GET', `/orgs/${o.orgId}`, o.token)).statusCode).toBe(200);
    expect(code(await w.inject('POST', '/auth/step-up', o.token, { password: 'wrong-pass-1' }))).toBe('WRONG_PASSWORD');
    expect((await w.inject('POST', '/auth/step-up', o.token, { password: PASSWORD })).statusCode).toBe(200);
    expect((await role()).statusCode).toBe(201);
  });
});

describe('limits and scans', () => {
  it('slows down one address, sign-in first', async () => {
    const limited = await buildApp({ ...testConfig(), RATE_LIMIT_PER_MINUTE: 40 });
    try {
      const signIn = () => limited.inject({ method: 'POST', url: '/auth/login', payload: { login: `${uniq()}@example.in`, password: 'wrong-pass-1' } });
      expect([await signIn(), await signIn(), await signIn()].map((r) => r.statusCode)).toEqual([401, 401, 429]);
      const health = await limited.inject({ method: 'GET', url: '/health' });
      expect(health.statusCode).toBe(200);
      const many = await Promise.all(Array.from({ length: 45 }, () => limited.inject({ method: 'GET', url: '/health' })));
      expect(code(many.find((r) => r.statusCode === 429)!)).toBe('RATE_LIMITED');
    } finally {
      await limited.close();
    }
  });

  it('refuses an upload the scanner flags, and every upload while it is down', async () => {
    let reply = 'stream: OK\0';
    let received = Buffer.alloc(0);
    const server = createServer((socket) => {
      let data = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        data = Buffer.concat([data, chunk]);
        if (data.subarray(-4).equals(Buffer.alloc(4))) { received = data; socket.end(reply); }
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as { port: number };
    const config = { ...testConfig(), CLAMAV_ADDRESS: `127.0.0.1:${port}` };
    const upload = () => storeUpload(config, 'scan-test', 'a.pdf', PDF);
    expect((await upload()).mime_type).toBe('application/pdf');
    const content = Buffer.from(PDF, 'base64');
    expect(received.subarray(0, 10).toString()).toBe('zINSTREAM\0');
    expect(received.readUInt32BE(10)).toBe(content.length);
    expect(received.subarray(14, 14 + content.length)).toEqual(content);
    reply = 'stream: Eicar-Test-Signature FOUND\0';
    await expect(upload()).rejects.toMatchObject({ code: 'VIRUS_FOUND' });
    await new Promise((done) => server.close(done));
    await expect(upload()).rejects.toMatchObject({ code: 'SCANNER_UNAVAILABLE' });
  });

  it('deletes only old technical records', async () => {
    const login = `${uniq()}@example.in`;
    const add = (days: number) => app.db.insertInto('login_attempts').values({ login_identifier: login, ip_address: '::1', succeeded: 0, attempted_at: sql<Date>`UTC_TIMESTAMP() - INTERVAL ${days} DAY` }).execute();
    await add(401);
    await add(399);
    expect((await runRetention(app.db, testConfig())).deleted).toBeGreaterThan(0);
    expect(await app.db.selectFrom('login_attempts').select('id').where('login_identifier', '=', login).execute()).toHaveLength(1);
  });
});

describe('a trainee asks about their data', () => {
  it('gives a full copy to the administrator, and erases only someone who was never enrolled', async () => {
    const t = await makeTraining(w);
    const c = await t.makeClass(1);
    const enrolled = await app.db.selectFrom('enrollments').select('student_id').where('id', '=', c.enrollmentIds[0]!).executeTakeFirstOrThrow();
    const url = (id: number, what: string) => `/orgs/${c.orgId}/students/${id}/${what}`;
    const copy = await t.ok('GET', url(Number(enrolled.student_id), 'export'), c.admin);
    expect(copy.student.full_name).toMatch(/^Trainee 0/);
    expect(copy.enrollments).toHaveLength(1);
    expect(copy.records.enrollment_status_history).toHaveLength(1);
    expect((await w.inject('GET', url(Number(enrolled.student_id), 'export'), c.principal)).statusCode).toBe(403);
    const reason = 'Asked by letter';
    expect(code(await w.inject('POST', url(Number(enrolled.student_id), 'erase'), c.admin, { reason }))).toBe('RECORDS_MUST_BE_KEPT');

    const name = `Applicant ${uniq()}`;
    const { studentId } = await t.ok('POST', `/orgs/${c.orgId}/students`, c.admin, {
      home_institute_id: c.instId, full_name: name, father_name: 'Father Name', mother_name: 'Mother Name', date_of_birth: '2007-05-15', gender: 'MALE', reservation_category_id: t.categoryId,
      sidh_highest_qualification: '10TH', mobile: '9811122233', address_line: 'Main Road', village_city: 'Patna', district_id: w.m.districtId, state_id: w.m.stateId, pin_code: '800001',
    });
    await t.ok('POST', `/orgs/${c.orgId}/students/${studentId}/documents`, c.admin, { doc_type: 'MARKSHEET', original_name: 'm.pdf', mime_type: 'application/pdf', content_base64: PDF });
    const { admissionId } = await t.ok('POST', `${c.base}/admissions`, c.admin, { student_id: studentId, batch_id: c.batchId, application_date: '2025-08-20', admission_mode: 'MERIT', seat_category_id: t.categoryId });
    expect(code(await w.inject('POST', url(studentId, 'erase'), c.admin, { reason }))).toBe('ADMISSION_OPEN');
    await t.ok('POST', `${c.base}/admissions/${admissionId}/submit`, c.admin);
    await t.ok('POST', `${c.base}/admissions/${admissionId}/reject`, c.admin, { reason: 'Withdrew' });
    const folder = join(testConfig().UPLOAD_DIR, `${c.orgId}/${studentId}`);
    expect(await readdir(folder)).toHaveLength(1);
    await t.ok('POST', url(studentId, 'erase'), c.admin, { reason });
    expect(await readdir(folder)).toHaveLength(0);
    const after = await t.ok('GET', url(studentId, 'export'), c.admin);
    expect(after.student).toMatchObject({ full_name: 'Erased', date_of_birth: '2007-01-01', email: null });
    expect(after.documents).toHaveLength(0);
    const audit = await app.db.selectFrom('audit_logs').select(['action', 'new_data', 'old_data']).where('organization_id', '=', c.orgId).execute();
    expect(JSON.stringify(audit)).not.toContain(name);
    expect(JSON.stringify(audit)).not.toContain('9811122233');
    expect(audit.map((a) => a.action)).toContain('STUDENT_ERASED');

    // A customer that did not pay can still give a trainee their data, but change nothing.
    await app.db.updateTable('organizations').set({ status: 'SUSPENDED', suspended_reason: 'Unpaid' }).where('id', '=', c.orgId).execute();
    expect((await w.inject('GET', url(studentId, 'export'), c.admin)).statusCode).toBe(200);
    expect(code(await w.inject('POST', url(studentId, 'erase'), c.admin, { reason }))).toBe('ORGANIZATION_READ_ONLY');
  });
});
