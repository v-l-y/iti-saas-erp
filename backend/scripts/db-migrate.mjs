// Apply the files of database/migrations that this database does not have yet, in order.
//   npm run db:migrate              (take a backup first: npm run backup)
// A file whose header asks for a check of the existing rows is never applied here; follow its header.
import 'dotenv/config';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createConnection } from 'mysql2/promise';

const dir = join(import.meta.dirname, '..', '..', 'database', 'migrations');
const conn = await createConnection({
  uri: process.env.DATABASE_URL,
  ...(process.env.DATABASE_SOCKET ? { socketPath: process.env.DATABASE_SOCKET } : {}),
  multipleStatements: true,
  charset: 'utf8mb4',
});
try {
  const [rows] = await conn.query('SELECT name FROM schema_migrations');
  const done = new Set(rows.map((r) => r.name));
  const pending = readdirSync(dir).filter((f) => /^\d{4}_.+\.sql$/.test(f) && !done.has(f.slice(0, -4))).sort();
  if (pending.length === 0) console.log('The database is up to date.');
  for (const file of pending) {
    const text = readFileSync(join(dir, file), 'utf8');
    if (/^-- Before applying/m.test(text)) throw new Error(`${file} needs a check of the existing rows first: read the comment at its top and apply it by hand`);
    await conn.query(text);
    console.log(`Applied ${file}`);
  }
} catch (error) {
  console.error(`Stopped: ${error.message}`);
  process.exitCode = 1;
} finally {
  await conn.end();
}
