// End-to-end test runner: creates a throwaway e2e database, starts the backend and the built
// frontend preview, runs Playwright against them, then removes the database and stops both servers.
// Database URL: E2E_DATABASE_URL, else TEST_DATABASE_URL, else mysql://erp:erp@127.0.0.1:3306.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createConnection } from 'mysql2/promise';
import { hash } from '@node-rs/argon2';

const frontendDir = join(import.meta.dirname, '..');
const rootDir = join(frontendDir, '..');
const dbName = 'iti_erp_e2e';
const backendPort = 3100;
const frontendPort = 4173;

const platformEmail = process.env.E2E_PLATFORM_EMAIL ?? 'platform@e2e.test';
const platformPassword = process.env.E2E_PLATFORM_PASSWORD ?? 'Platform-pass-2026';

const baseUrl = process.env.E2E_DATABASE_URL ?? process.env.TEST_DATABASE_URL ?? 'mysql://erp:erp@127.0.0.1:3306';
const url = new URL(baseUrl);
const connectionConfig = {
  host: url.hostname,
  port: Number(url.port || 3306),
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  ...(process.env.DATABASE_SOCKET ? { socketPath: process.env.DATABASE_SOCKET } : {}),
};
url.pathname = `/${dbName}`;
const databaseUrl = url.toString();

function log(message) {
  console.log(`[e2e] ${message}`);
}

async function prepareDatabase() {
  const conn = await createConnection({ ...connectionConfig, multipleStatements: true });
  try {
    await conn.query(`DROP DATABASE IF EXISTS ${dbName}`);
    const schema = readFileSync(join(rootDir, 'database', 'schema.sql'), 'utf8')
      .replace(/CREATE DATABASE IF NOT EXISTS iti_erp\b/, `CREATE DATABASE IF NOT EXISTS ${dbName}`)
      .replace(/USE iti_erp;/, `USE ${dbName};`);
    await conn.query(schema);
    await conn.query(`USE ${dbName}`);
    for (const file of readdirSync(join(rootDir, 'database', 'seeds')).filter((f) => f.endsWith('.sql')).sort()) {
      await conn.query(readFileSync(join(rootDir, 'database', 'seeds', file), 'utf8'));
    }
    for (const file of ['003_india_districts.sql', '004_state_rules.sql']) await conn.query(readFileSync(join(rootDir, 'database', 'masters', file), 'utf8'));
    const passwordHash = await hash(platformPassword, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
    await conn.query('INSERT INTO users (name, email, user_type, password_hash) VALUES (?, ?, ?, ?)', [
      'Platform Admin',
      platformEmail,
      'PLATFORM',
      passwordHash,
    ]);
    await conn.query(
      `INSERT INTO cts_trades (dgt_trade_code, name, trade_type, duration_months, min_qualification, seats_per_unit)
       VALUES ('ELEC', 'Electrician', 'ENGINEERING', 24, '10TH', 20),
              ('SEW6', 'Sewing Technology', 'NON_ENGINEERING', 6, '8TH', 20),
              ('COPA', 'Computer Operator and Programming Assistant', 'ENGINEERING', 12, '10TH', 24),
              ('FITT', 'Fitter', 'ENGINEERING', 24, '10TH', 20),
              ('WELD', 'Welder', 'ENGINEERING', 12, '8TH', 20)`,
    );
  } finally {
    await conn.end();
  }
}

async function dropDatabase() {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      const conn = await createConnection({ ...connectionConfig, multipleStatements: true });
      try {
        await conn.query(`DROP DATABASE IF EXISTS ${dbName}`);
      } finally {
        await conn.end();
      }
      return;
    } catch (error) {
      if (attempt === 5) {
        console.warn(`[e2e] Could not drop ${dbName}: ${error instanceof Error ? error.message : error}`);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

function startProcess(name, command, args, options, logs) {
  const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const collect = (chunk) => {
    output += chunk.toString();
    if (output.length > 20000) output = output.slice(-20000);
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  logs.set(name, () => output);
  return child;
}

function stopProcess(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    child.once('exit', done);
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
    setTimeout(done, 5000);
  });
}

async function waitFor(urlToCheck, label, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(urlToCheck);
      if (response.ok) return;
    } catch {
      // Server not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${label} at ${urlToCheck}`);
}

async function main() {
  const logs = new Map();
  let backend;
  let frontend;
  let exitCode = 1;
  try {
    log(`creating ${dbName}`);
    await prepareDatabase();

    const backendUrl = `http://127.0.0.1:${backendPort}`;
    log(`starting backend on ${backendUrl}`);
    backend = startProcess(
      'backend',
      process.execPath,
      [join(rootDir, 'backend', 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'src/server.ts'],
      {
        cwd: join(rootDir, 'backend'),
        env: {
          ...process.env,
          NODE_ENV: 'test',
          RATE_LIMIT_PER_MINUTE: '0',
          MFA_SECRET_KEY: 'only-for-the-throwaway-e2e-database',
          PORT: String(backendPort),
          DATABASE_URL: databaseUrl,
          OUTBOX_DRY_RUN: 'true',
          PLATFORM_LEGAL_NAME: 'E2E ERP Seller',
          PLATFORM_ADDRESS: 'Patna, Bihar',
          PLATFORM_GSTIN: '10ABCDE1234F1Z5',
          PLATFORM_SAC_CODE: '998315',
        },
      },
      logs,
    );
    await waitFor(`${backendUrl}/health`, 'backend');

    const frontendUrl = `http://127.0.0.1:${frontendPort}`;
    log(`starting frontend preview on ${frontendUrl}`);
    frontend = startProcess(
      'frontend',
      process.execPath,
      [join(frontendDir, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(frontendPort), '--strictPort'],
      {
        cwd: frontendDir,
        env: { ...process.env, VITE_API_PROXY_TARGET: backendUrl },
      },
      logs,
    );
    await waitFor(frontendUrl, 'frontend preview');

    log('running Playwright');
    const playwright = spawn(
      process.execPath,
      [join(frontendDir, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', ...process.argv.slice(2)],
      {
        cwd: frontendDir,
        env: {
          ...process.env,
          E2E_BASE_URL: frontendUrl,
          E2E_API_URL: backendUrl,
          E2E_WORKER_DATABASE_URL: databaseUrl,
          E2E_PLATFORM_EMAIL: platformEmail,
          E2E_PLATFORM_PASSWORD: platformPassword,
        },
        stdio: 'inherit',
      },
    );
    exitCode = await new Promise((resolve) => playwright.on('exit', (code) => resolve(code ?? 1)));
  } catch (error) {
    console.error(`[e2e] ${error instanceof Error ? error.message : error}`);
    for (const [name, getOutput] of logs) {
      const output = getOutput();
      if (output.trim()) console.error(`--- ${name} output ---\n${output}`);
    }
  } finally {
    await stopProcess(frontend);
    await stopProcess(backend);
    await dropDatabase();
  }
  process.exit(exitCode);
}

await main();
