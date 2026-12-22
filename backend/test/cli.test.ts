import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, makeWorld, PASSWORD, testConfig, uniq } from './helpers.js';

let w: Awaited<ReturnType<typeof makeWorld>>;
beforeAll(async () => { w = await makeWorld(); });
afterAll(async () => w?.app.close());

const backendDir = join(import.meta.dirname, '..');

/** Run one of the real CLI entry points against the isolated test database. */
function runCli(script: string, args: string[], extraEnv: Record<string, string> = {}) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', script, ...args], {
    cwd: backendDir,
    env: { ...process.env, DATABASE_URL: testConfig().DATABASE_URL, ...extraEnv },
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  return result;
}

describe('operator CLI', () => {
  it('resets a password and clears login failures with audit rows', async () => {
    const { token, adminEmail } = await w.onboard('TRIAL');
    for (let i = 0; i < 3; i++) {
      await w.inject('POST', '/auth/login', null, { login: adminEmail, password: 'Wrong-pass-2026' });
    }

    const newPassword = 'New-Strong-pass-2026';
    const reset = runCli('src/cli/ops.ts', ['reset-password', '--login', adminEmail], { OPS_NEW_PASSWORD: newPassword });
    expect(reset.status, reset.stderr || reset.stdout).toBe(0);
    expect((await w.inject('GET', '/auth/me', token)).statusCode).toBe(401);
    const failures = await w.app.db.selectFrom('login_attempts').select(({ fn }) => fn.countAll<number>().as('n')).where('login_identifier', '=', adminEmail).where('succeeded', '=', 0).executeTakeFirstOrThrow();
    expect(Number(failures.n)).toBe(0);
    expect((await w.inject('POST', '/auth/login', null, { login: adminEmail, password: PASSWORD })).statusCode).toBe(401);
    expect(await login(w.app, adminEmail, newPassword)).toBeTruthy();

    const user = await w.app.db.selectFrom('users').select('id').where('email', '=', adminEmail).executeTakeFirstOrThrow();
    const resetAudit = await w.app.db.selectFrom('audit_logs').select(['action', 'request_id']).where('action', '=', 'OPS_PASSWORD_RESET').where('entity_id', '=', user.id).executeTakeFirst();
    expect(resetAudit).toMatchObject({ action: 'OPS_PASSWORD_RESET', request_id: 'cli' });

    for (let i = 0; i < 3; i++) {
      await w.inject('POST', '/auth/login', null, { login: adminEmail, password: 'Wrong-pass-2026' });
    }
    const unlock = runCli('src/cli/ops.ts', ['unlock-login', '--login', adminEmail]);
    expect(unlock.status, unlock.stderr || unlock.stdout).toBe(0);
    const remaining = await w.app.db.selectFrom('login_attempts').select(({ fn }) => fn.countAll<number>().as('n')).where('login_identifier', '=', adminEmail).where('succeeded', '=', 0).executeTakeFirstOrThrow();
    expect(Number(remaining.n)).toBe(0);
    const unlockAudit = await w.app.db.selectFrom('audit_logs').select(['action', 'request_id']).where('action', '=', 'OPS_LOGIN_UNLOCKED').orderBy('id', 'desc').executeTakeFirst();
    expect(unlockAudit).toMatchObject({ action: 'OPS_LOGIN_UNLOCKED', request_id: 'cli' });
  });

  it('creates a platform administrator with an audit row', async () => {
    const email = `cli-admin-${uniq()}@example.in`;
    const result = runCli('src/cli/create-platform-admin.ts', ['--email', email, '--name', 'CLI Admin'], { PLATFORM_ADMIN_PASSWORD: PASSWORD });
    expect(result.status, result.stderr || result.stdout).toBe(0);
    const token = await login(w.app, email, PASSWORD);
    expect((await w.inject('GET', '/auth/me', token)).json().user.userType).toBe('PLATFORM');
    const user = await w.app.db.selectFrom('users').select('id').where('email', '=', email).executeTakeFirstOrThrow();
    const audit = await w.app.db.selectFrom('audit_logs').select(['action', 'request_id']).where('action', '=', 'PLATFORM_ADMIN_CREATED').where('entity_id', '=', user.id).executeTakeFirst();
    expect(audit).toMatchObject({ action: 'PLATFORM_ADMIN_CREATED', request_id: 'cli' });
  });

  it('changes organization status together with its audit row', async () => {
    const { orgId, token } = await w.onboard('TRIAL');
    const org = await w.app.db.selectFrom('organizations').select('code').where('id', '=', orgId).executeTakeFirstOrThrow();
    const result = runCli('src/cli/ops.ts', ['set-org-status', '--org', org.code, '--status', 'SUSPENDED', '--reason', 'CLI test']);
    expect(result.status, result.stderr || result.stdout).toBe(0);
    const read = await w.inject('GET', `/orgs/${orgId}`, token);
    expect(read.json().organization).toMatchObject({ status: 'SUSPENDED', suspended_reason: 'CLI test' });
    const write = await w.inject('PATCH', `/orgs/${orgId}`, token, { display_name: 'Suspended edit' });
    expect(write.statusCode).toBe(403);
    expect(write.json().error.code).toBe('ORGANIZATION_READ_ONLY');
    const audit = await w.app.db.selectFrom('audit_logs').select(['action', 'request_id']).where('action', '=', 'OPS_ORG_STATUS').where('organization_id', '=', orgId).executeTakeFirst();
    expect(audit).toMatchObject({ action: 'OPS_ORG_STATUS', request_id: 'cli' });
  });

  it('revokes one user and all sessions with audit rows', async () => {
    const one = await w.onboard('TRIAL');
    const single = runCli('src/cli/ops.ts', ['revoke-sessions', '--login', one.adminEmail]);
    expect(single.status, single.stderr || single.stdout).toBe(0);
    expect((await w.inject('GET', '/auth/me', one.token)).statusCode).toBe(401);
    const user = await w.app.db.selectFrom('users').select('id').where('email', '=', one.adminEmail).executeTakeFirstOrThrow();
    const singleAudit = await w.app.db.selectFrom('audit_logs').select(['action', 'request_id']).where('action', '=', 'OPS_SESSIONS_REVOKED').where('entity_id', '=', user.id).executeTakeFirst();
    expect(singleAudit).toMatchObject({ action: 'OPS_SESSIONS_REVOKED', request_id: 'cli' });

    const all = await w.onboard('TRIAL');
    const allResult = runCli('src/cli/ops.ts', ['revoke-sessions', '--all']);
    expect(allResult.status, allResult.stderr || allResult.stdout).toBe(0);
    expect((await w.inject('GET', '/auth/me', all.token)).statusCode).toBe(401);
    const allAudit = await w.app.db.selectFrom('audit_logs').select(['action', 'request_id']).where('action', '=', 'OPS_ALL_SESSIONS_REVOKED').orderBy('id', 'desc').executeTakeFirst();
    expect(allAudit).toMatchObject({ action: 'OPS_ALL_SESSIONS_REVOKED', request_id: 'cli' });
  });
});
