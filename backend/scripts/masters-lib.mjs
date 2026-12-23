// The official DGT masters (database/masters/*.sql): rows that exist are never changed.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '..', '..', 'database', 'masters');
const TABLES = { cts_trades: 'trades', trade_subjects: 'subjects', academic_sessions: 'sessions', academic_intakes: 'intakes', exam_cycles: 'exam cycles' };

/** Runs the files on a connection with `multipleStatements` and says what was added. */
export async function applyMasters(conn) {
  const count = async () => Promise.all(Object.keys(TABLES).map(async (t) => Number((await conn.query(`SELECT COUNT(*) AS n FROM ${t}`))[0][0].n)));
  const before = await count();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) await conn.query(readFileSync(join(dir, file), 'utf8'));
  const after = await count();
  console.log(`DGT masters added: ${Object.values(TABLES).map((name, i) => `${after[i] - before[i]} ${name}`).join(', ')}`);
}
