import { Kysely, MysqlDialect, sql, type Transaction } from 'kysely';
import { createPool } from 'mysql2';
import type { DB } from './types.js';

export type Database = Kysely<DB>;
export type Tx = Transaction<DB>;

export function createDatabase(url: string, socketPath?: string): Database {
  const pool = createPool({
    uri: url,
    ...(socketPath ? { socketPath } : {}),
    connectionLimit: 10,
    // All DATETIME / TIMESTAMP values are stored and read as UTC.
    timezone: 'Z',
    // DECIMAL money values stay strings, never floats.
    // DATE columns come back as 'YYYY-MM-DD' strings (no timezone shifts); DECIMAL money stays a string.
    dateStrings: ['DATE'],
    decimalNumbers: false,
    supportBigNumbers: true,
    bigNumberStrings: false,
  });
  // TIMESTAMP columns are converted from the session's zone, and a MySQL on a computer in India has IST as its default.
  pool.on('connection', (connection) => { connection.query("SET time_zone = '+00:00'"); });
  return new Kysely<DB>({ dialect: new MysqlDialect({ pool }) });
}

/**
 * Run work inside a READ COMMITTED transaction. Code that checks a total before writing must first
 * lock a parent row (batch, fee account, drawer) with SELECT ... FOR UPDATE. Under REPEATABLE READ an
 * earlier plain read would freeze the snapshot, and after waiting for that lock the total would still
 * miss what the other transaction just committed.
 */
export async function inTransaction<T>(db: Database, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction().setIsolationLevel('read committed').execute(work);
}

export async function ping(db: Database): Promise<void> {
  await sql`SELECT 1`.execute(db);
}

export function insertedId(result: { insertId?: bigint | number | undefined }): number {
  if (result.insertId === undefined) throw new Error('Insert did not return an id');
  return Number(result.insertId);
}
