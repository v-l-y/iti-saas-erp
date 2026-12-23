import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createConnection } from 'mysql2/promise';

export const TEST_DB = process.env.TEST_DB_NAME ?? 'iti_erp_test';

/** Fresh test database: the real schema (renamed) plus all seed files, and the districts and rules of all States. */
export default async function setup() {
  const base = process.env.TEST_DATABASE_URL ?? 'mysql://erp:erp@127.0.0.1:3306';
  const root = join(import.meta.dirname, '..', '..', 'database');
  const schema = readFileSync(join(root, 'schema.sql'), 'utf8')
    .replace(/CREATE DATABASE IF NOT EXISTS iti_erp\b/, `CREATE DATABASE ${TEST_DB}`)
    .replace(/USE iti_erp;/, `USE ${TEST_DB};`);

  const conn = await createConnection({ uri: base, multipleStatements: true });
  await conn.query(`DROP DATABASE IF EXISTS ${TEST_DB}`);
  await conn.query(schema);
  await conn.query(`USE ${TEST_DB}`);
  for (const file of readdirSync(join(root, 'seeds')).filter((f) => f.endsWith('.sql')).sort()) {
    await conn.query(readFileSync(join(root, 'seeds', file), 'utf8'));
  }
  for (const file of ['003_india_districts.sql', '004_state_rules.sql']) await conn.query(readFileSync(join(root, 'masters', file), 'utf8'));
  await conn.end();
  process.env.DATABASE_URL = `${base.replace(/\/$/, '')}/${TEST_DB}`;
}
