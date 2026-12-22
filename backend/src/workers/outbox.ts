import { sql } from 'kysely';
import type { Config } from '../config.js';
import { inTransaction, type Database } from '../db/index.js';
import { deliverMessage, type Channel, type OutboxMessage } from '../services/notifications.js';

export interface OutboxResult {
  claimed: number;
  sent: number;
  failed: number;
  retrying: number;
}

function parsePayload(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Claim and send one batch of due outbox rows.
 *
 * A row is claimed by moving it to SENDING and pushing send_after forward by OUTBOX_STALE_SECONDS.
 * If the process dies mid-send, a later run reclaims it once that window passes. Failures use
 * exponential backoff; after OUTBOX_MAX_ATTEMPTS the row is FAILED and its invitation token is
 * removed from the payload (it is also removed as soon as the message is SENT).
 */
export async function processOutbox(db: Database, config: Config): Promise<OutboxResult> {
  const result: OutboxResult = { claimed: 0, sent: 0, failed: 0, retrying: 0 };

  const claimed = await inTransaction(db, async (tx) => {
    const rows = await tx
      .selectFrom('notification_outbox')
      .selectAll()
      .where('status', '=', 'PENDING')
      .where('send_after', '<=', sql<Date>`UTC_TIMESTAMP()`)
      .orderBy('id')
      .limit(config.OUTBOX_BATCH_SIZE)
      .forUpdate()
      .execute();
    if (rows.length === 0) return [];
    await tx
      .updateTable('notification_outbox')
      .set({ status: 'SENDING', send_after: sql<Date>`UTC_TIMESTAMP() + INTERVAL ${config.OUTBOX_STALE_SECONDS} SECOND` })
      .where('id', 'in', rows.map((r) => r.id))
      .execute();
    return rows;
  });
  result.claimed = claimed.length;

  for (const row of claimed) {
    const message: OutboxMessage = {
      id: Number(row.id),
      channel: row.channel as Channel,
      recipient: row.recipient,
      template_code: row.template_code,
      payload: parsePayload(row.payload),
      organization_id: row.organization_id === null ? null : Number(row.organization_id),
      institute_id: row.institute_id === null ? null : Number(row.institute_id),
    };
    try {
      await deliverMessage(db, config, message);
      await db
        .updateTable('notification_outbox')
        .set({
          status: 'SENT',
          sent_at: sql<Date>`UTC_TIMESTAMP()`,
          last_error: null,
          payload: sql<string>`JSON_REMOVE(payload, '$.token')`,
        })
        .where('id', '=', message.id)
        .where('status', '=', 'SENDING')
        .execute();
      result.sent += 1;
    } catch (error) {
      const attempts = Number(row.attempts) + 1;
      const terminal = attempts >= config.OUTBOX_MAX_ATTEMPTS;
      const backoff = Math.min(config.OUTBOX_RETRY_BASE_SECONDS * 2 ** Math.max(0, attempts - 1), 3600);
      await db
        .updateTable('notification_outbox')
        .set({
          status: terminal ? 'FAILED' : 'PENDING',
          attempts,
          last_error: String((error as Error).message ?? error).slice(0, 500),
          send_after: sql<Date>`UTC_TIMESTAMP() + INTERVAL ${backoff} SECOND`,
          // No retry is left, so do not keep a usable invitation token in the row.
          ...(terminal ? { payload: sql<string>`JSON_REMOVE(payload, '$.token')` } : {}),
        })
        .where('id', '=', message.id)
        .where('status', '=', 'SENDING')
        .execute();
      if (terminal) result.failed += 1;
      else result.retrying += 1;
    }
  }
  return result;
}

/** Put rows stuck in SENDING by a crashed worker back into the queue. */
export async function recoverStaleOutbox(db: Database): Promise<number> {
  const changed = await db
    .updateTable('notification_outbox')
    .set({ status: 'PENDING', last_error: 'Worker stopped while sending; retrying' })
    .where('status', '=', 'SENDING')
    .where('send_after', '<', sql<Date>`UTC_TIMESTAMP()`)
    .executeTakeFirst();
  return Number(changed.numUpdatedRows);
}
