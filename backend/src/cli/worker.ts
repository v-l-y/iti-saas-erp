/**
 * Background worker process: notification outbox, subscription lifecycle, PRN cut-off.
 *
 *   npm run worker                 (loop every WORKER_INTERVAL_SECONDS)
 *   npm run worker -- --once       (one pass, suitable for cron)
 */
import { loadConfig } from '../config.js';
import { createDatabase } from '../db/index.js';
import { runWorkerOnce, startWorker } from '../workers/index.js';

const config = loadConfig();
const db = createDatabase(config.DATABASE_URL, config.DATABASE_SOCKET);
const once = process.argv.includes('--once');

if (once) {
  try {
    const result = await runWorkerOnce(db, config);
    console.log(JSON.stringify(result));
  } finally {
    await db.destroy();
  }
} else {
  const stop = startWorker(db, config);
  const shutdown = async () => {
    stop();
    await db.destroy();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
