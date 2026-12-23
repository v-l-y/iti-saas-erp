import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** Settings shared by backup and backup-check, from the same .env the API uses. */
export function settings(env = process.env) {
  const url = new URL(env.DATABASE_URL ?? '');
  const dbName = url.pathname.slice(1);
  if (!/^[A-Za-z0-9_]+$/.test(dbName)) throw new Error('DATABASE_URL must name a database');
  const keepDays = Number(env.BACKUP_KEEP_DAYS ?? 30);
  if (!Number.isInteger(keepDays) || keepDays < 1) throw new Error('BACKUP_KEEP_DAYS must be a whole number of days, at least 1');
  return {
    dbName,
    connection: {
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      ...(env.DATABASE_SOCKET ? { socketPath: env.DATABASE_SOCKET } : { host: url.hostname, port: Number(url.port || 3306) }),
    },
    backupDir: resolve(env.BACKUP_DIR ?? './backups'),
    uploadDir: resolve(env.UPLOAD_DIR ?? './uploads'),
    keepDays,
  };
}

/** mysqldump / mysql, from MYSQL_BIN_DIR when they are not on the PATH (e.g. C:\xampp\mysql\bin). */
export const program = (name, env = process.env) => (env.MYSQL_BIN_DIR ? join(env.MYSQL_BIN_DIR, name) : name);

export function programVersion(name) {
  const run = spawnSync(program(name), ['--version'], { encoding: 'utf8' });
  if (run.error) throw new Error(`Cannot run ${program(name)}. Install the MySQL client or set MYSQL_BIN_DIR in .env.`);
  return run.stdout;
}

/** Run `work` with an option file that holds the password, so it never shows in the process list. */
export async function withOptionFile(connection, work) {
  const dir = mkdtempSync(join(tmpdir(), 'iti-backup-'));
  const file = join(dir, 'client.cnf');
  const quote = (v) => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const where = connection.socketPath ? [`socket=${quote(connection.socketPath)}`] : [`host=${quote(connection.host)}`, `port=${connection.port}`];
  writeFileSync(file, ['[client]', `user=${quote(connection.user)}`, `password=${quote(connection.password)}`, ...where, ''].join('\n'), { mode: 0o600 });
  try {
    return await work(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const backupPattern = (dbName) => new RegExp(`^${dbName}_\\d{8}T\\d{6}Z\\.sql\\.gz$`);
