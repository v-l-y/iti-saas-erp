// The official masters: DGT's, the districts of India and the rules of the States (database/masters/*.sql): rows that exist are never changed.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '..', '..', 'database', 'masters');
const TABLES = { cts_trades: 'trades', trade_subjects: 'subjects', academic_sessions: 'sessions', academic_intakes: 'intakes', exam_cycles: 'exam cycles', districts: 'districts', reservation_categories: 'seat categories', state_admission_policies: 'State rules' };

/** Runs the files on a connection with `multipleStatements` and says what was added. */
export async function applyMasters(conn) {
  const count = async () => Promise.all(Object.keys(TABLES).map(async (t) => Number((await conn.query(`SELECT COUNT(*) AS n FROM ${t}`))[0][0].n)));
  const before = await count();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) await conn.query(readFileSync(join(dir, file), 'utf8'));
  const after = await count();
  console.log(`Masters added: ${Object.values(TABLES).map((name, i) => `${after[i] - before[i]} ${name}`).join(', ')}`);
}
