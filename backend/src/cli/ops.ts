/**
 * Operator commands for the platform team (run on the server).
 *
 *   npm run ops -- reset-password --login user@example.in        (new password from OPS_NEW_PASSWORD)
 *   npm run ops -- revoke-sessions --login user@example.in
 *   npm run ops -- revoke-sessions --all                           (signs everyone out)
 *   npm run ops -- unlock-login --login user@example.in
 *   npm run ops -- disable-mfa --login user@example.in            (lost phone: check who is asking first)
 *   npm run ops -- set-org-status --org shiksha-society --status SUSPENDED --reason "Unpaid invoice"
 *
 * Every command writes an audit_logs row with action OPS_*.
 */
import { sql } from 'kysely';
import { hashPassword, passwordProblem } from '../auth/crypto.js';
import { loadConfig } from '../config.js';
import { createDatabase, type Database, type Tx } from '../db/index.js';

const args = process.argv.slice(2);
const command = args[0];
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i > -1 ? args[i + 1] : undefined;
};
const flag = (name: string) => args.includes(`--${name}`);

function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

async function findUser(db: Database, login: string) {
  const user = await db
    .selectFrom('users')
    .select(['id', 'name', 'status'])
    .where((eb) => eb.or([eb('email', '=', login.toLowerCase()), eb('mobile', '=', login)]))
    .executeTakeFirst();
  if (!user) fail(`No user with login ${login}`);
  return { id: Number(user.id), name: user.name, status: user.status };
}

async function log(db: Database | Tx, action: string, entityType: string, entityId: number, organizationId: number | null, data: unknown) {
  await db
    .insertInto('audit_logs')
    .values({ organization_id: organizationId, action, entity_type: entityType, entity_id: entityId, new_data: JSON.stringify(data), request_id: 'cli' })
    .execute();
}

const config = loadConfig();
const db = createDatabase(config.DATABASE_URL, config.DATABASE_SOCKET);
try {
  switch (command) {
    case 'reset-password': {
      const login = opt('login') ?? fail('--login is required');
      const password = process.env.OPS_NEW_PASSWORD ?? fail('Set OPS_NEW_PASSWORD (kept out of shell history)');
      const problem = passwordProblem(password);
      if (problem) fail(problem);
      const user = await findUser(db, login);
      const passwordHash = await hashPassword(password);
      await db.transaction().execute(async (tx) => {
        await tx.updateTable('users').set({ password_hash: passwordHash, password_changed_at: sql<Date>`UTC_TIMESTAMP()`, status: 'ACTIVE' }).where('id', '=', user.id).execute();
        await tx.updateTable('auth_sessions').set({ revoked_at: sql<Date>`UTC_TIMESTAMP()` }).where('user_id', '=', user.id).where('revoked_at', 'is', null).execute();
        await tx.updateTable('password_reset_tokens').set({ used_at: sql<Date>`UTC_TIMESTAMP()` }).where('user_id', '=', user.id).where('used_at', 'is', null).execute();
        await tx.deleteFrom('login_attempts').where('user_id', '=', user.id).where('succeeded', '=', 0).execute();
        await log(tx, 'OPS_PASSWORD_RESET', 'user', user.id, null, { login });
      });
      console.log(`Password reset for ${user.name}; their sessions were signed out.`);
      break;
    }
    case 'revoke-sessions': {
      if (flag('all')) {
        const count = await db.transaction().execute(async (tx) => {
          const r = await tx.updateTable('auth_sessions').set({ revoked_at: sql<Date>`UTC_TIMESTAMP()` }).where('revoked_at', 'is', null).executeTakeFirst();
          const n = Number(r.numUpdatedRows);
          await log(tx, 'OPS_ALL_SESSIONS_REVOKED', 'auth_session', 0, null, { count: n });
          return n;
        });
        console.log(`Signed out ${count} sessions.`);
        break;
      }
      const user = await findUser(db, opt('login') ?? fail('--login or --all is required'));
      const count = await db.transaction().execute(async (tx) => {
        const r = await tx.updateTable('auth_sessions').set({ revoked_at: sql<Date>`UTC_TIMESTAMP()` }).where('user_id', '=', user.id).where('revoked_at', 'is', null).executeTakeFirst();
        const n = Number(r.numUpdatedRows);
        await log(tx, 'OPS_SESSIONS_REVOKED', 'user', user.id, null, { count: n });
        return n;
      });
      console.log(`Signed out ${count} sessions of ${user.name}.`);
      break;
    }
    case 'unlock-login': {
      const login = (opt('login') ?? fail('--login is required')).toLowerCase();
      const cleared = await db.transaction().execute(async (tx) => {
        const r = await tx.deleteFrom('login_attempts').where('login_identifier', '=', login).where('succeeded', '=', 0).executeTakeFirst();
        const n = Number(r.numDeletedRows);
        await log(tx, 'OPS_LOGIN_UNLOCKED', 'login', 0, null, { login, cleared: n });
        return n;
      });
      console.log(`Cleared ${cleared} failed attempts for ${login}.`);
      break;
    }
    case 'disable-mfa': {
      const user = await findUser(db, opt('login') ?? fail('--login is required'));
      await db.transaction().execute(async (tx) => {
        await tx.updateTable('users').set({ mfa_secret_enc: null, mfa_enabled_at: null, mfa_last_step: null }).where('id', '=', user.id).execute();
        await tx.updateTable('auth_sessions').set({ revoked_at: sql<Date>`UTC_TIMESTAMP()` }).where('user_id', '=', user.id).where('revoked_at', 'is', null).execute();
        await log(tx, 'OPS_MFA_DISABLED', 'user', user.id, null, {});
      });
      console.log(`Two-step sign-in is off for ${user.name}; their sessions were signed out.`);
      break;
    }
    case 'set-org-status': {
      const code = opt('org') ?? fail('--org <code> is required');
      const status = opt('status') as 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CANCELLED' | undefined;
      if (!status || !['TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED'].includes(status)) fail('--status must be TRIAL, ACTIVE, SUSPENDED or CANCELLED');
      const reason = opt('reason');
      if (status === 'SUSPENDED' && !reason) fail('--reason is required when suspending');
      const org = await db.selectFrom('organizations').select(['id', 'status']).where('code', '=', code).executeTakeFirst();
      if (!org) fail(`No organization with code ${code}`);
      await db.transaction().execute(async (tx) => {
        await tx.updateTable('organizations').set({ status, suspended_reason: status === 'SUSPENDED' ? reason! : null }).where('id', '=', org.id).execute();
        await log(tx, 'OPS_ORG_STATUS', 'organization', Number(org.id), Number(org.id), { from: org.status, to: status, reason });
      });
      console.log(`Organization ${code}: ${org.status} -> ${status}${status === 'SUSPENDED' || status === 'CANCELLED' ? ' (read-only now)' : ''}`);
      break;
    }
    default:
      fail('Commands: reset-password, revoke-sessions, unlock-login, disable-mfa, set-org-status (see the comment at the top of src/cli/ops.ts)');
  }
} finally {
  await db.destroy();
}
