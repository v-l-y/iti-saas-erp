import { sql } from 'kysely';
import { indianDate } from '../dates.js';
import type { Config } from '../config.js';
import type { Database } from '../db/index.js';

export interface RetentionResult {
  deleted: number;
}

/** Rows per table and pass, so the job never holds a long lock. The next pass goes on. */
const BATCH = 1000;

/** The tables have no index on the date, so once a day is enough. */
let finishedOn = '';

/**
 * Delete technical records with personal data once they are old enough. Trainee, exam, fee and audit records are
 * never deleted here: how long they are kept is for the institute and the law to decide.
 */
export async function runRetention(db: Database, config: Config): Promise<RetentionResult> {
  if (config.LOG_RETENTION_DAYS === 0 || finishedOn === indianDate()) return { deleted: 0 };
  const before = sql<Date>`UTC_TIMESTAMP() - INTERVAL ${config.LOG_RETENTION_DAYS} DAY`;
  const results = [
    await db.deleteFrom('login_attempts').where('attempted_at', '<', before).limit(BATCH).executeTakeFirst(),
    await db.deleteFrom('auth_sessions').where('expires_at', '<', before).limit(BATCH).executeTakeFirst(),
    await db.deleteFrom('password_reset_tokens').where('expires_at', '<', before).limit(BATCH).executeTakeFirst(),
    await db.deleteFrom('notification_outbox').where('created_at', '<', before).where('status', 'in', ['SENT', 'FAILED']).limit(BATCH).executeTakeFirst(),
  ];
  const counts = results.map((r) => Number(r.numDeletedRows));
  if (counts.every((n) => n < BATCH)) finishedOn = indianDate();
  return { deleted: counts.reduce((n, c) => n + c, 0) };
}
