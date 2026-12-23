// Load the official masters into a database that exists: trades, exam subjects, sessions, intakes, exam cycles, the districts
// of all States, and the State rules.
//   npm run db:masters              (safe to run again: it adds what is missing and changes nothing)
import 'dotenv/config';
import { createConnection } from 'mysql2/promise';
import { applyMasters } from './masters-lib.mjs';

const conn = await createConnection({
  uri: process.env.DATABASE_URL,
  ...(process.env.DATABASE_SOCKET ? { socketPath: process.env.DATABASE_SOCKET } : {}),
  multipleStatements: true,
  charset: 'utf8mb4',
});
try {
  await applyMasters(conn);
} catch (error) {
  console.error(`Stopped: ${error.message}`);
  process.exitCode = 1;
} finally {
  await conn.end();
}
