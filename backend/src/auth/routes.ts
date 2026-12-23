import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import type { Config } from '../config.js';
import { inTransaction, insertedId } from '../db/index.js';
import { AppError } from '../errors.js';
import { requireUser } from './context.js';
import { hashPassword, newToken, passwordProblem, sha256, verifyPassword } from './crypto.js';

export const loginBody = z.object({
  login: z.string().trim().min(3).max(191), // email or 10-digit mobile
  password: z.string().min(1).max(200),
});

export const acceptBody = z.object({
  token: z.string().min(20).max(200),
  name: z.string().trim().min(2).max(150),
  password: z.string().min(1).max(200),
});

export const forgotPasswordBody = z.object({ login: z.string().trim().min(3).max(191) });
export const resetPasswordBody = z.object({ token: z.string().min(20).max(200), password: z.string().min(1).max(200) });

/** Reset links one account can ask for in an hour. */
const MAX_RESETS_PER_HOUR = 3;

const invalidLogin = () => new AppError(401, 'INVALID_LOGIN', 'Wrong login or password');

export function authRoutes(app: FastifyInstance, config: Config) {
  /**
   * Lock a login after too many recent failures. Counting per identifier + IP stops one source from
   * guessing; the higher per-identifier ceiling stops guessing spread over many IPs. A stranger can
   * therefore no longer lock someone out with 5 requests from one address.
   */
  async function assertNotLocked(login: string, ip: string) {
    const window = sql<Date>`UTC_TIMESTAMP() - INTERVAL ${config.LOGIN_WINDOW_MINUTES} MINUTE`;
    const row = await app.db
      .selectFrom('login_attempts')
      .select(({ fn }) => [
        fn.countAll<number>().as('total'),
        fn.sum<number>(sql`CASE WHEN ip_address = ${ip} THEN 1 ELSE 0 END`).as('fromIp'),
      ])
      .where('login_identifier', '=', login)
      .where('succeeded', '=', 0)
      .where('attempted_at', '>', window)
      .executeTakeFirstOrThrow();
    if (Number(row.fromIp ?? 0) >= config.LOGIN_MAX_FAILURES || Number(row.total) >= config.LOGIN_MAX_FAILURES_PER_LOGIN) {
      throw new AppError(429, 'TOO_MANY_ATTEMPTS', `Too many failed attempts. Try again in ${config.LOGIN_WINDOW_MINUTES} minutes.`);
    }
  }

  async function recordAttempt(login: string, userId: number | bigint | null, ip: string, ok: boolean, reason: string | null) {
    await app.db
      .insertInto('login_attempts')
      .values({ login_identifier: login, user_id: userId === null ? null : Number(userId), ip_address: ip, succeeded: ok ? 1 : 0, failure_reason: ok ? null : reason })
      .execute();
  }

  app.post('/auth/login', async (request, reply) => {
    const body = loginBody.parse(request.body);
    const login = body.login.toLowerCase();

    const ip = request.ip.slice(0, 45);
    await assertNotLocked(login, ip);

    const user = await app.db
      .selectFrom('users')
      .select(['id', 'name', 'password_hash', 'status', 'user_type'])
      .where((eb) => eb.or([eb('email', '=', login), eb('mobile', '=', login)]))
      .executeTakeFirst();

    const ok = !!user && user.status === 'ACTIVE' && (await verifyPassword(user.password_hash, body.password));
    await recordAttempt(login, user ? user.id : null, ip, ok, !user ? 'UNKNOWN_USER' : user.status !== 'ACTIVE' ? 'USER_NOT_ACTIVE' : 'WRONG_PASSWORD');
    if (!ok || !user) throw invalidLogin();

    const { token, hash } = newToken();
    await app.db
      .insertInto('auth_sessions')
      .values({
        user_id: user.id,
        token_hash: hash,
        ip_address: ip,
        user_agent: request.headers['user-agent']?.slice(0, 255) ?? null,
        expires_at: sql<Date>`UTC_TIMESTAMP() + INTERVAL ${config.SESSION_TTL_HOURS} HOUR`,
      })
      .execute();
    await app.db.updateTable('users').set({ last_login_at: sql<Date>`UTC_TIMESTAMP()` }).where('id', '=', user.id).execute();

    return reply.status(200).send({ token, expiresInHours: config.SESSION_TTL_HOURS, user: { id: Number(user.id), name: user.name, userType: user.user_type } });
  });

  /**
   * Send a password-reset link to the account's own email (or mobile). The answer is always the same, so
   * it does not tell a stranger which logins exist. The token itself is only in the message.
   */
  app.post('/auth/password/forgot', async (request, reply) => {
    const login = forgotPasswordBody.parse(request.body).login.toLowerCase();
    const user = await app.db
      .selectFrom('users')
      .select(['id', 'email', 'mobile', 'password_hash', 'status', 'user_type'])
      .where((eb) => eb.or([eb('email', '=', login), eb('mobile', '=', login)]))
      .executeTakeFirst();
    // Someone who never accepted an invitation has no password to reset.
    if (user && user.status === 'ACTIVE' && user.user_type !== 'STUDENT' && user.password_hash) {
      const { token, hash } = newToken();
      await inTransaction(app.db, async (tx) => {
        await tx.selectFrom('users').select('id').where('id', '=', user.id).forUpdate().execute();
        const recent = await tx
          .selectFrom('password_reset_tokens')
          .select(({ fn }) => fn.countAll<number>().as('n'))
          .where('user_id', '=', user.id)
          .where('created_at', '>', sql<Date>`NOW() - INTERVAL 1 HOUR`)
          .executeTakeFirstOrThrow();
        if (Number(recent.n) >= MAX_RESETS_PER_HOUR) return;
        await tx
          .insertInto('password_reset_tokens')
          .values({ user_id: user.id, token_hash: hash, expires_at: sql<Date>`UTC_TIMESTAMP() + INTERVAL ${config.PASSWORD_RESET_TTL_MINUTES} MINUTE` })
          .execute();
        await tx
          .insertInto('notification_outbox')
          .values({
            channel: user.email ? 'EMAIL' : 'SMS',
            recipient: (user.email ?? user.mobile)!,
            template_code: 'PASSWORD_RESET',
            payload: JSON.stringify({ token }),
            send_after: sql<Date>`UTC_TIMESTAMP()`,
          })
          .execute();
        await audit(tx, request, { action: 'PASSWORD_RESET_REQUESTED', entityType: 'user', entityId: Number(user.id) });
      });
    }
    return reply.status(202).send({ ok: true });
  });

  /** Set a new password with a reset link; signs the account out everywhere and clears its lockout. */
  app.post('/auth/password/reset', async (request) => {
    const body = resetPasswordBody.parse(request.body);
    const invalid = () => new AppError(410, 'RESET_LINK_INVALID', 'This reset link is invalid, used or expired; ask for a new one');
    const row = await app.db
      .selectFrom('password_reset_tokens as t')
      .innerJoin('users as u', 'u.id', 't.user_id')
      .select(['t.id', 't.user_id'])
      .where('t.token_hash', '=', sha256(body.token))
      .where('t.used_at', 'is', null)
      .where('t.expires_at', '>', sql<Date>`UTC_TIMESTAMP()`)
      .where('u.status', '=', 'ACTIVE')
      .executeTakeFirst();
    if (!row) throw invalid();
    const problem = passwordProblem(body.password);
    if (problem) throw new AppError(422, 'WEAK_PASSWORD', problem);
    const passwordHash = await hashPassword(body.password);
    const userId = Number(row.user_id);
    await inTransaction(app.db, async (tx) => {
      // Claim this link; using it also ends every other open link of the account.
      const claimed = await tx.updateTable('password_reset_tokens').set({ used_at: sql<Date>`UTC_TIMESTAMP()` }).where('id', '=', row.id).where('used_at', 'is', null).executeTakeFirst();
      if (Number(claimed.numUpdatedRows) !== 1) throw invalid();
      await tx.updateTable('password_reset_tokens').set({ used_at: sql<Date>`UTC_TIMESTAMP()` }).where('user_id', '=', userId).where('used_at', 'is', null).execute();
      await tx.updateTable('users').set({ password_hash: passwordHash, password_changed_at: sql<Date>`UTC_TIMESTAMP()` }).where('id', '=', userId).execute();
      await tx.updateTable('auth_sessions').set({ revoked_at: sql<Date>`UTC_TIMESTAMP()` }).where('user_id', '=', userId).where('revoked_at', 'is', null).execute();
      await tx.deleteFrom('login_attempts').where('user_id', '=', userId).where('succeeded', '=', 0).execute();
      await audit(tx, request, { action: 'PASSWORD_RESET', entityType: 'user', entityId: userId });
    });
    return { ok: true };
  });

  app.post('/auth/logout', async (request, reply) => {
    const user = requireUser(request);
    await app.db.updateTable('auth_sessions').set({ revoked_at: sql<Date>`UTC_TIMESTAMP()` }).where('id', '=', user.sessionId).execute();
    return reply.status(204).send();
  });

  /** Who am I, and where can I work: every active membership with its role and permissions. */
  app.get('/auth/me', async (request) => {
    const user = requireUser(request);
    const rows = await app.db
      .selectFrom('memberships as m')
      .innerJoin('organizations as o', 'o.id', 'm.organization_id')
      .innerJoin('roles as r', 'r.id', 'm.role_id')
      .leftJoin('institutes as i', 'i.id', 'm.institute_id')
      .select([
        'm.id as membershipId',
        'o.id as organizationId',
        'o.display_name as organizationName',
        'o.status as organizationStatus',
        'i.id as instituteId',
        'i.official_name as instituteName',
        'r.id as roleId',
        'r.code as roleCode',
        'r.name as roleName',
      ])
      .where('m.user_id', '=', user.id)
      .where('m.status', '=', 'ACTIVE')
      .orderBy('o.display_name')
      .execute();

    const membershipIds = rows.map((r) => Number(r.membershipId));
    const permissionsByMembership = new Map<number, Set<string>>(membershipIds.map((id) => [id, new Set<string>()]));
    if (membershipIds.length > 0) {
      const grants = await app.db
        .selectFrom('role_permissions as rp')
        .innerJoin('permissions as p', 'p.id', 'rp.permission_id')
        .select(['rp.role_id as roleId', 'p.code'])
        .where('rp.role_id', 'in', [...new Set(rows.map((r) => r.roleId))])
        .execute();
      for (const r of rows) {
        const set = permissionsByMembership.get(Number(r.membershipId))!;
        grants.filter((g) => g.roleId === r.roleId).forEach((g) => set.add(g.code));
      }
      const overrides = await app.db
        .selectFrom('membership_permission_overrides as o')
        .innerJoin('permissions as p', 'p.id', 'o.permission_id')
        .select(['o.membership_id as membershipId', 'p.code', 'o.effect'])
        .where('o.membership_id', 'in', membershipIds)
        .execute();
      for (const o of overrides) {
        const set = permissionsByMembership.get(Number(o.membershipId));
        if (!set) continue;
        if (o.effect === 'GRANT') set.add(o.code);
        else set.delete(o.code);
      }
    }

    return {
      user: { id: user.id, name: user.name, userType: user.userType },
      memberships: rows.map((r) => ({
        membershipId: Number(r.membershipId),
        organization: { id: Number(r.organizationId), name: r.organizationName, status: r.organizationStatus },
        institute: r.instituteId ? { id: Number(r.instituteId), name: r.instituteName } : null,
        role: { code: r.roleCode, name: r.roleName },
        permissions: [...(permissionsByMembership.get(Number(r.membershipId)) ?? [])].sort(),
      })),
    };
  });

  /**
   * Accept an invitation: creates the user (or reuses an existing one with the same email/mobile,
   * in which case the existing password must be given), and activates the membership.
   */
  app.post('/auth/invitations/accept', async (request, reply) => {
    const body = acceptBody.parse(request.body);
    const invite = await app.db
      .selectFrom('invitations')
      .selectAll()
      .where('token_hash', '=', sha256(body.token))
      .executeTakeFirst();
    if (!invite || invite.accepted_at) throw new AppError(404, 'INVITATION_INVALID', 'This invitation is invalid or already used');
    if (new Date(invite.expires_at).getTime() < Date.now()) throw new AppError(410, 'INVITATION_EXPIRED', 'This invitation has expired');

    const org = await app.db.selectFrom('organizations').select('status').where('id', '=', invite.organization_id).executeTakeFirstOrThrow();
    if (org.status === 'SUSPENDED' || org.status === 'CANCELLED') {
      throw new AppError(403, 'ORGANIZATION_READ_ONLY', 'This organization is suspended; invitations cannot be accepted');
    }

    const existing = await app.db
      .selectFrom('users')
      .select(['id', 'password_hash', 'status', 'user_type'])
      .where((eb) => {
        const ors = [];
        if (invite.email) ors.push(eb('email', '=', invite.email));
        if (invite.mobile) ors.push(eb('mobile', '=', invite.mobile));
        return eb.or(ors);
      })
      .executeTakeFirst();

    if (existing && (existing.status !== 'ACTIVE' || existing.user_type !== 'STAFF')) {
      throw new AppError(403, 'USER_NOT_ACTIVE', 'This account cannot accept staff invitations');
    }
    if (existing?.password_hash) {
      // Same throttling as /auth/login, so the invitation cannot be used to guess the account's password.
      const loginId = (invite.email ?? invite.mobile)!;
      const ip = request.ip.slice(0, 45);
      await assertNotLocked(loginId, ip);
      if (!(await verifyPassword(existing.password_hash, body.password))) {
        await recordAttempt(loginId, existing.id, ip, false, 'INVITE_WRONG_PASSWORD');
        throw new AppError(401, 'INVALID_LOGIN', 'You already have an account; enter its current password to accept');
      }
    }
    if (!existing?.password_hash) {
      const problem = passwordProblem(body.password);
      if (problem) throw new AppError(422, 'WEAK_PASSWORD', problem);
    }
    const passwordHash = existing?.password_hash ? null : await hashPassword(body.password);

    const result = await inTransaction(app.db, async (tx) => {
      let userId: number;
      if (existing) {
        userId = Number(existing.id);
        if (passwordHash) {
          await tx.updateTable('users').set({ password_hash: passwordHash, password_changed_at: sql<Date>`UTC_TIMESTAMP()` }).where('id', '=', userId).execute();
        }
      } else {
        userId = insertedId(
          await tx
            .insertInto('users')
            .values({ name: body.name, email: invite.email, mobile: invite.mobile, password_hash: passwordHash, password_changed_at: sql<Date>`UTC_TIMESTAMP()` })
            .executeTakeFirstOrThrow(),
        );
      }
      // Claim the invitation atomically so it cannot be used twice.
      const claimed = await tx
        .updateTable('invitations')
        .set({ accepted_at: sql<Date>`UTC_TIMESTAMP()`, accepted_user_id: userId })
        .where('id', '=', invite.id)
        .where('accepted_at', 'is', null)
        .executeTakeFirst();
      if (Number(claimed.numUpdatedRows) !== 1) throw new AppError(409, 'INVITATION_INVALID', 'This invitation was already used');

      const membership = await tx
        .selectFrom('memberships')
        .select(['id', 'status', 'revoked_at'])
        .where('user_id', '=', userId)
        .where('organization_id', '=', invite.organization_id)
        .where('role_id', '=', invite.role_id)
        .where(invite.institute_id === null ? sql<boolean>`institute_id IS NULL` : sql<boolean>`institute_id = ${invite.institute_id}`)
        .executeTakeFirst();
      if (membership?.status === 'REVOKED' && membership.revoked_at && new Date(membership.revoked_at) > new Date(invite.created_at)) {
        // An invitation issued before the revocation must not undo it.
        throw new AppError(409, 'INVITATION_SUPERSEDED', 'This access was revoked after the invitation was sent; ask for a new invitation');
      }
      if (membership) {
        await tx.updateTable('memberships').set({ status: 'ACTIVE', revoked_at: null, revoked_by: null }).where('id', '=', membership.id).execute();
        if (membership.status === 'REVOKED') {
          await audit(tx, request, {
            organizationId: Number(invite.organization_id),
            instituteId: invite.institute_id === null ? null : Number(invite.institute_id),
            action: 'MEMBERSHIP_REACTIVATED', entityType: 'membership', entityId: Number(membership.id),
          });
        }
      } else {
        await tx
          .insertInto('memberships')
          .values({
            user_id: userId,
            organization_id: invite.organization_id,
            institute_id: invite.institute_id,
            role_id: invite.role_id,
            status: 'ACTIVE',
            invited_by: invite.invited_by,
          })
          .execute();
      }
      await audit(tx, request, {
        organizationId: Number(invite.organization_id),
        instituteId: invite.institute_id === null ? null : Number(invite.institute_id),
        action: 'INVITATION_ACCEPTED',
        entityType: 'invitation',
        entityId: Number(invite.id),
      });
      return { userId };
    });
    return reply.status(200).send({ userId: result.userId, organizationId: Number(invite.organization_id) });
  });
}
