import { sql } from 'kysely';
import type { Config } from '../config.js';
import type { Database } from '../db/index.js';
import { AppError } from '../errors.js';

/**
 * Lock a login after too many recent failures. Counting per identifier + IP stops one source from
 * guessing; the higher per-identifier ceiling stops guessing spread over many IPs. A stranger can
 * therefore no longer lock someone out with 5 requests from one address. A correct sign-in from an
 * address starts its count again: typing errors of the whole morning do not add up.
 */
export async function assertNotLocked(db: Database, config: Config, login: string, ip: string): Promise<void> {
  const window = sql<Date>`UTC_TIMESTAMP() - INTERVAL ${config.LOGIN_WINDOW_MINUTES} MINUTE`;
  const success = await db.selectFrom('login_attempts').select(({ fn }) => fn.max<number>('id').as('id')).where('login_identifier', '=', login).where('ip_address', '=', ip).where('succeeded', '=', 1).where('attempted_at', '>', window).executeTakeFirst();
  const lastSuccess = Number(success?.id ?? 0);
  const row = await db
    .selectFrom('login_attempts')
    .select(({ fn }) => [
      fn.countAll<number>().as('total'),
      fn.sum<number>(sql`CASE WHEN ip_address = ${ip} AND id > ${lastSuccess} THEN 1 ELSE 0 END`).as('fromIp'),
    ])
    .where('login_identifier', '=', login)
    .where('succeeded', '=', 0)
    .where('attempted_at', '>', window)
    .executeTakeFirstOrThrow();
  if (Number(row.fromIp ?? 0) >= config.LOGIN_MAX_FAILURES || Number(row.total) >= config.LOGIN_MAX_FAILURES_PER_LOGIN) {
    throw new AppError(429, 'TOO_MANY_ATTEMPTS', `Too many failed attempts. Try again in ${config.LOGIN_WINDOW_MINUTES} minutes.`);
  }
}

export async function recordAttempt(db: Database, login: string, userId: number | bigint | null, ip: string, ok: boolean, reason: string | null): Promise<void> {
  await db
    .insertInto('login_attempts')
    .values({ login_identifier: login, user_id: userId === null ? null : Number(userId), ip_address: ip, succeeded: ok ? 1 : 0, failure_reason: ok ? null : reason })
    .execute();
}
