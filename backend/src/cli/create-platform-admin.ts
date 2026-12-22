/**
 * Create the first platform administrator (the SaaS operator's own login).
 *   npm run create-platform-admin -- --email you@example.in --name "Your Name"
 * The password is read from the PLATFORM_ADMIN_PASSWORD environment variable so it never
 * appears in shell history.
 */
import { hashPassword, passwordProblem } from '../auth/crypto.js';
import { loadConfig } from '../config.js';
import { createDatabase, insertedId } from '../db/index.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const email = arg('email')?.toLowerCase();
const name = arg('name') ?? 'Platform Admin';
const password = process.env.PLATFORM_ADMIN_PASSWORD;

if (!email || !password) {
  console.error('Usage: PLATFORM_ADMIN_PASSWORD=... npm run create-platform-admin -- --email you@example.in [--name "Name"]');
  process.exit(2);
}
const problem = passwordProblem(password);
if (problem) {
  console.error(problem);
  process.exit(2);
}

const config = loadConfig();
const db = createDatabase(config.DATABASE_URL, config.DATABASE_SOCKET);
try {
  const passwordHash = await hashPassword(password);
  await db.transaction().execute(async (tx) => {
    const inserted = await tx.insertInto('users').values({ name, email, user_type: 'PLATFORM', password_hash: passwordHash }).executeTakeFirstOrThrow();
    const userId = insertedId(inserted);
    await tx.insertInto('audit_logs').values({
      action: 'PLATFORM_ADMIN_CREATED', entity_type: 'user', entity_id: userId,
      new_data: JSON.stringify({ email, name, userType: 'PLATFORM' }), request_id: 'cli',
    }).execute();
  });
  console.log(`Platform administrator ${email} created.`);
} finally {
  await db.destroy();
}
