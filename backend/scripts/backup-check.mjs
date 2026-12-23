// Prove that a backup can be restored: load it into a scratch database, compare, drop the scratch database.
//   npm run backup:check                      (newest file in BACKUP_DIR)
//   npm run backup:check -- path/to/file.sql.gz
// The live database is only read. The MySQL user needs rights on <database>_restore_check.
import 'dotenv/config';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { createConnection } from 'mysql2/promise';
import { backupPattern, program, programVersion, settings, withOptionFile } from './backup-lib.mjs';

const { dbName, connection, backupDir } = settings();
const scratch = `${dbName}_restore_check`;
const COUNTED = ['organizations', 'institutes', 'users', 'students', 'admissions', 'enrollments', 'fee_payments', 'student_fee_ledger_entries', 'trainee_attendance'];

function chooseFile() {
  if (process.argv[2]) return resolve(process.argv[2]);
  const files = existsSync(backupDir) ? readdirSync(backupDir).filter((f) => backupPattern(dbName).test(f)).sort() : [];
  if (files.length === 0) throw new Error(`No backup of ${dbName} in ${backupDir}`);
  return join(backupDir, files.at(-1));
}

const value = async (conn, query, params = []) => Object.values((await conn.query(query, params))[0][0])[0];
const tableCount = (conn, db) => value(conn, 'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ?', [db]);

let conn;
let created = false;
try {
  const file = chooseFile();
  programVersion('mysql');
  conn = await createConnection({ ...connection, dateStrings: true });
  // CREATE without IF NOT EXISTS: a database that somebody else made is never overwritten or dropped.
  await conn.query(`CREATE DATABASE \`${scratch}\``);
  created = true;
  await withOptionFile(connection, async (optionFile) => {
    const load = spawn(program('mysql'), [`--defaults-extra-file=${optionFile}`, '--default-character-set=utf8mb4', scratch], { stdio: ['pipe', 'inherit', 'inherit'] });
    const exited = new Promise((done, reject) => { load.on('error', reject); load.on('close', done); });
    const [code] = await Promise.all([exited, pipeline(createReadStream(file), createGunzip(), load.stdin)]);
    if (code !== 0) throw new Error(`Loading the backup stopped with code ${code}`);
  });

  const problems = [];
  const [restored, live] = [await tableCount(conn, scratch), await tableCount(conn, dbName)];
  if (restored !== live) problems.push(`the backup has ${restored} tables and views, the live database ${live}`);
  console.log(`Restored ${file}`);
  for (const table of COUNTED) {
    const backup = await value(conn, `SELECT COUNT(*) FROM \`${scratch}\`.\`${table}\``);
    const now = await value(conn, `SELECT COUNT(*) FROM \`${dbName}\`.\`${table}\``);
    console.log(`  ${table.padEnd(28)} backup ${String(backup).padStart(8)}   now ${String(now).padStart(8)}`);
    if (backup === 0 && now > 0) console.log('    note: empty in the backup; fine only if the first rows are newer than the backup');
  }
  console.log(`  last recorded action in the backup: ${await value(conn, `SELECT MAX(created_at) FROM \`${scratch}\`.audit_logs`) ?? 'none'} UTC`);
  const [files] = await conn.query(`SELECT storage_key FROM \`${scratch}\`.files WHERE deleted_at IS NULL`);
  const missing = files.filter((f) => !existsSync(join(backupDir, 'uploads', f.storage_key)));
  if (missing.length > 0) problems.push(`${missing.length} of ${files.length} documents are missing from ${join(backupDir, 'uploads')}`);
  else console.log(`  documents: all ${files.length} present`);
  if (problems.length > 0) throw new Error(problems.join('; '));
  console.log('Backup is good.');
} catch (error) {
  console.error(`BACKUP CHECK FAILED: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (created) await conn.query(`DROP DATABASE \`${scratch}\``);
  await conn?.end();
}
