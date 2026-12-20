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
  return new Kysely<DB>({ dialect: new MysqlDialect({ pool }) });
}

/**
 * Run work inside a transaction (MySQL default isolation, REPEATABLE READ). Code that checks a total
 * before writing must lock the rows it depends on with SELECT ... FOR UPDATE inside the transaction.
 */
export async function inTransaction<T>(db: Database, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction().execute(work);
}

export async function ping(db: Database): Promise<void> {
  await sql`SELECT 1`.execute(db);
}

export function insertedId(result: { insertId?: bigint | number | undefined }): number {
  if (result.insertId === undefined) throw new Error('Insert did not return an id');
  return Number(result.insertId);
}
