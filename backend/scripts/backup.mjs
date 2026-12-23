// Daily backup: the whole database plus the uploaded documents.
//   npm run backup
// Writes BACKUP_DIR/<database>_<UTC time>.sql.gz and copies new uploads to BACKUP_DIR/uploads.
// Old database files are removed after BACKUP_KEEP_DAYS, but only when this run succeeded.
// Exits with 1 on any failure, so a scheduler can report it.
import 'dotenv/config';
import { spawn } from 'node:child_process';
import { constants, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { copyFile, readdir } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { backupPattern, program, programVersion, settings, withOptionFile } from './backup-lib.mjs';

const { dbName, connection, backupDir, uploadDir, keepDays } = settings();

async function dumpDatabase() {
  // MariaDB's mysqldump (XAMPP) does not know this option, and MySQL's needs it.
  const gtid = /mariadb/i.test(programVersion('mysqldump')) ? [] : ['--set-gtid-purged=OFF'];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const target = join(backupDir, `${dbName}_${stamp}.sql.gz`);
  const partial = `${target}.part`;
  let tail = '';
  const watchEnd = new Transform({
    transform(chunk, _encoding, done) {
      tail = (tail + chunk.toString('latin1')).slice(-200);
      done(null, chunk);
    },
  });
  try {
    await withOptionFile(connection, async (optionFile) => {
      const dump = spawn(program('mysqldump'), [`--defaults-extra-file=${optionFile}`, '--default-character-set=utf8mb4', '--single-transaction', '--no-tablespaces', '--routines', ...gtid, dbName], { stdio: ['ignore', 'pipe', 'inherit'] });
      const exited = new Promise((resolve, reject) => { dump.on('error', reject); dump.on('close', resolve); });
      // Business data: readable only by the account that runs the backup.
      const [code] = await Promise.all([exited, pipeline(dump.stdout, watchEnd, createGzip(), createWriteStream(partial, { mode: 0o600 }))]);
      if (code !== 0) throw new Error(`mysqldump stopped with code ${code}`);
    });
    if (!tail.includes('-- Dump completed')) throw new Error('The dump is incomplete');
    renameSync(partial, target);
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  }
  return target;
}

/** Uploads are never changed after they are written, so only files not copied yet are needed. */
async function copyUploads() {
  if (!existsSync(uploadDir)) return 0;
  let copied = 0;
  for (const entry of await readdir(uploadDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const source = join(entry.parentPath, entry.name);
    const target = join(backupDir, 'uploads', relative(uploadDir, source));
    if (existsSync(target) && statSync(target).size === statSync(source).size) continue;
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    const partial = `${target}.part`;
    await copyFile(source, partial, constants.COPYFILE_FICLONE);
    renameSync(partial, target);
    copied += 1;
  }
  return copied;
}

function removeOld(newest) {
  const limit = Date.now() - keepDays * 86_400_000;
  const old = readdirSync(backupDir).filter((f) => backupPattern(dbName).test(f) && join(backupDir, f) !== newest && statSync(join(backupDir, f)).mtimeMs < limit);
  for (const f of old) rmSync(join(backupDir, f));
  return old.length;
}

try {
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  // Database first: every document it mentions is then already on disk to be copied.
  const file = await dumpDatabase();
  const copied = await copyUploads();
  const removed = removeOld(file);
  console.log(`Backup ready: ${file} (${(statSync(file).size / 1024).toFixed(0)} KB), ${copied} new document(s) copied, ${removed} old backup(s) removed`);
} catch (error) {
  console.error(`BACKUP FAILED: ${error.message}`);
  process.exitCode = 1;
}
