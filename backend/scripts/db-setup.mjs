// Create the database from database/schema.sql and apply database/seeds/*.sql and the official masters (database/masters/*.sql).
// Refuses to touch a database that already has tables, so it can never wipe real data.
import 'dotenv/config';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createConnection } from 'mysql2/promise';
import { applyMasters } from './masters-lib.mjs';

const url = new URL(process.env.DATABASE_URL ?? '');
const dbName = url.pathname.slice(1);
if (!/^[A-Za-z0-9_]+$/.test(dbName)) throw new Error('DATABASE_URL must name a database');
url.pathname = '/';
const root = join(import.meta.dirname, '..', '..', 'database');
const socketPath = process.env.DATABASE_SOCKET;
const conn = await createConnection({ uri: url.toString(), multipleStatements: true, ...(socketPath ? { socketPath } : {}) });
const [rows] = await conn.query('SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ?', [dbName]);
if (rows[0].n > 0) {
  console.error(`Database ${dbName} already has tables; not touching it.`);
  process.exit(1);
}
const schema = readFileSync(join(root, 'schema.sql'), 'utf8')
  .replace(/CREATE DATABASE IF NOT EXISTS iti_erp\b/, `CREATE DATABASE IF NOT EXISTS ${dbName}`)
  .replace(/USE iti_erp;/, `USE ${dbName};`);
await conn.query(schema);
await conn.query(`USE ${dbName}`);
for (const f of readdirSync(join(root, 'seeds')).filter((x) => x.endsWith('.sql')).sort()) {
  await conn.query(readFileSync(join(root, 'seeds', f), 'utf8'));
  console.log(`applied seed ${f}`);
}
await applyMasters(conn);
await conn.end();
console.log(`Database ${dbName} ready.`);
