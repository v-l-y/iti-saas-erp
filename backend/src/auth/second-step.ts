import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Config } from '../config.js';
import type { Database } from '../db/index.js';
import { AppError } from '../errors.js';
import { requireUser } from './context.js';
import { verifyPassword } from './crypto.js';
import { assertNotLocked, recordAttempt } from './lockout.js';
import { base32, matchingStep, newSecret, openSecret, otpauthUri, sealSecret } from './totp.js';

export const authenticatorCode = z.string().trim().regex(/^\d{6}$/);
const password = z.string().min(1).max(200);
export const mfaSetupBody = z.object({ password });
export const mfaEnableBody = z.object({ code: authenticatorCode });
export const confirmBody = z.object({ password, code: authenticatorCode.optional() });

interface MfaUser { id: number | bigint; mfa_secret_enc: Buffer | null; mfa_enabled_at: Date | null }

/** Null when the code is right (or not needed); otherwise what is wrong. A code works once. */
export async function checkCode(db: Database, config: Config, user: MfaUser, code: string | undefined): Promise<'MISSING' | 'WRONG' | null> {
  if (!user.mfa_enabled_at) return null;
  if (!code) return 'MISSING';
  if (!config.MFA_SECRET_KEY || !user.mfa_secret_enc) return 'WRONG';
  const step = matchingStep(openSecret(user.mfa_secret_enc, config.MFA_SECRET_KEY, Number(user.id)), code);
  if (step === null) return 'WRONG';
  const claimed = await db.updateTable('users').set({ mfa_last_step: step }).where('id', '=', Number(user.id))
    .where((eb) => eb.or([eb('mfa_last_step', 'is', null), eb('mfa_last_step', '<', step)])).executeTakeFirst();
  return Number(claimed.numUpdatedRows) === 1 ? null : 'WRONG';
}

export function codeError(problem: 'MISSING' | 'WRONG'): AppError {
  return problem === 'MISSING'
    ? new AppError(401, 'MFA_REQUIRED', 'Enter the 6-digit code of your authenticator app')
    : new AppError(401, 'MFA_CODE_WRONG', 'The code is wrong or was used already; wait for the next one');
}

export function secondStepRoutes(app: FastifyInstance, config: Config) {
  const wrongPassword = () => new AppError(422, 'WRONG_PASSWORD', 'The password is wrong');

  /** The signed-in person proves again who they are. Failures count towards the lock of the login. */
  async function confirmIdentity(request: FastifyRequest, body: z.infer<typeof confirmBody>) {
    const { id } = requireUser(request);
    const user = await app.db.selectFrom('users').select(['id', 'email', 'mobile', 'password_hash', 'mfa_secret_enc', 'mfa_enabled_at']).where('id', '=', id).executeTakeFirstOrThrow();
    const login = (user.email ?? user.mobile)!;
    const ip = request.ip.slice(0, 45);
    await assertNotLocked(app.db, config, login, ip);
    const right = await verifyPassword(user.password_hash, body.password);
    const problem = right ? await checkCode(app.db, config, user, body.code) : null;
    if (!right || problem === 'WRONG') await recordAttempt(app.db, login, id, ip, false, right ? 'WRONG_CODE' : 'WRONG_PASSWORD');
    // 422, not 401: the session itself is fine, so the web app must not sign the person out.
    if (!right) throw wrongPassword();
    if (problem) throw new AppError(422, codeError(problem).code, codeError(problem).message);
    return { user, login };
  }

  /** Make a new secret for the authenticator app. It counts only once a code of it was entered. */
  app.post('/auth/mfa/setup', async (request) => {
    const body = mfaSetupBody.parse(request.body);
    if (!config.MFA_SECRET_KEY) throw new AppError(503, 'MFA_NOT_CONFIGURED', 'Two-step sign-in is not set up on this server');
    const { user, login } = await confirmIdentity(request, body).catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'MFA_REQUIRED') throw new AppError(409, 'MFA_ALREADY_ON', 'Two-step sign-in is on already; turn it off first to change the phone');
      throw error;
    });
    const secret = newSecret();
    await app.db.updateTable('users').set({ mfa_secret_enc: sealSecret(secret, config.MFA_SECRET_KEY, Number(user.id)), mfa_last_step: null }).where('id', '=', user.id).where('mfa_enabled_at', 'is', null).execute();
    return { secret: base32(secret), uri: otpauthUri(secret, login) };
  });

  app.post('/auth/mfa/enable', async (request) => {
    const { id } = requireUser(request);
    const { code } = mfaEnableBody.parse(request.body);
    const user = await app.db.selectFrom('users').select(['id', 'mfa_secret_enc', 'mfa_enabled_at']).where('id', '=', id).executeTakeFirstOrThrow();
    if (user.mfa_enabled_at) throw new AppError(409, 'MFA_ALREADY_ON', 'Two-step sign-in is on already; turn it off first to change the phone');
    if (await checkCode(app.db, config, { ...user, mfa_enabled_at: new Date() }, code)) throw new AppError(422, 'MFA_CODE_WRONG', 'The code is wrong or was used already; wait for the next one');
    await app.db.updateTable('users').set({ mfa_enabled_at: sql<Date>`UTC_TIMESTAMP()` }).where('id', '=', id).execute();
    await audit(app.db, request, { action: 'MFA_ENABLED', entityType: 'user', entityId: id });
    return { ok: true };
  });

  app.post('/auth/mfa/disable', async (request) => {
    const { user } = await confirmIdentity(request, confirmBody.parse(request.body));
    await app.db.updateTable('users').set({ mfa_secret_enc: null, mfa_enabled_at: null, mfa_last_step: null }).where('id', '=', user.id).execute();
    await audit(app.db, request, { action: 'MFA_DISABLED', entityType: 'user', entityId: Number(user.id) });
    return { ok: true };
  });

  /** Open the window for sensitive actions again (see STEP_UP_ROUTES). */
  app.post('/auth/step-up', async (request) => {
    await confirmIdentity(request, confirmBody.parse(request.body));
    await app.db.updateTable('auth_sessions').set({ step_up_until: sql<Date>`UTC_TIMESTAMP() + INTERVAL ${config.STEP_UP_MINUTES} MINUTE` }).where('id', '=', requireUser(request).sessionId).execute();
    return { ok: true, minutes: config.STEP_UP_MINUTES };
  });
}
