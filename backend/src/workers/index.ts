import type { Config } from '../config.js';
import type { Database } from '../db/index.js';
import { processOutbox, recoverStaleOutbox, type OutboxResult } from './outbox.js';
import { runPrnCutoff, type PrnCutoffResult } from './prn-cutoff.js';
import { runRetention, type RetentionResult } from './retention.js';
import { runReminders, type ReminderResult } from './reminders.js';
import { runSubscriptionLifecycle, type SubscriptionLifecycleResult } from './subscriptions.js';

export interface WorkerPassResult {
  outbox: OutboxResult;
  staleOutboxRecovered: number;
  subscriptions: SubscriptionLifecycleResult;
  prnCutoff: PrnCutoffResult;
  reminders: ReminderResult;
  retention: RetentionResult;
}

/** One pass of every background job. Safe to call repeatedly or from a cron/CLI. */
export async function runWorkerOnce(db: Database, config: Config): Promise<WorkerPassResult> {
  const staleOutboxRecovered = await recoverStaleOutbox(db);
  const subscriptions = await runSubscriptionLifecycle(db, config);
  const prnCutoff = await runPrnCutoff(db);
  const reminders = await runReminders(db, config);
  const outbox = await processOutbox(db, config);
  const retention = await runRetention(db, config);
  return { outbox, staleOutboxRecovered, subscriptions, prnCutoff, reminders, retention };
}

/**
 * Start the long-running worker loop. A pass never overlaps itself: the next interval starts after
 * the previous pass finishes. Errors are logged and the loop continues.
 */
export function startWorker(
  db: Database,
  config: Config,
  log: (line: string) => void = (line) => console.log(line),
): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;

  async function tick() {
    if (stopped) return;
    try {
      const result = await runWorkerOnce(db, config);
      const { outbox, subscriptions } = result;
      if (outbox.claimed || subscriptions.trialsExpired || subscriptions.markedPastDue || subscriptions.expired || result.prnCutoff.deactivated) {
        log(JSON.stringify({ at: new Date().toISOString(), ...result }));
      }
    } catch (error) {
      log(JSON.stringify({ at: new Date().toISOString(), error: (error as Error).message }));
    }
    if (!stopped) timer = setTimeout(tick, config.WORKER_INTERVAL_SECONDS * 1000);
  }

  void tick();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
