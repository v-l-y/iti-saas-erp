import { Kysely, MysqlDialect, sql } from 'kysely';
import { createPool } from 'mysql2';
export function createDatabase(url, socketPath) {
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
    return new Kysely({ dialect: new MysqlDialect({ pool }) });
}
/** Run work inside a transaction with the strictest isolation MySQL offers for financial posting. */
export async function inTransaction(db, work) {
    return db.transaction().execute(work);
}
export async function ping(db) {
    await sql `SELECT 1`.execute(db);
}
export function insertedId(result) {
    if (result.insertId === undefined)
        throw new Error('Insert did not return an id');
    return Number(result.insertId);
}
//# sourceMappingURL=index.js.map