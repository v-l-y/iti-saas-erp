import 'dotenv/config';
import { z } from 'zod';

const DEV_FILE_SECRET = 'dev-file-signing-secret-change-me';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** The address the API listens on; 127.0.0.1 when Nginx runs on the same server. */
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),
  // Optional Unix socket (e.g. /var/run/mysqld/mysqld.sock). Recommended in production: MySQL 8's
  // default caching_sha2_password refuses a new user's first TCP login without TLS, and a socket
  // never leaves the machine.
  DATABASE_SOCKET: z.string().optional(),
  CORS_ORIGINS: z.string().default(''),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(12),
  LOGIN_MAX_FAILURES: z.coerce.number().int().positive().default(5),          // per login + IP
  LOGIN_MAX_FAILURES_PER_LOGIN: z.coerce.number().int().positive().default(20), // per login, any IP
  LOGIN_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),
  // Calls one address may make in a minute; sign-in and similar calls get a twentieth of it. Everybody in one ITI
  // usually shares an address. 0 = no limit.
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(0).default(1200),
  // Sensitive actions (STEP_UP_ROUTES) need the password again after this many minutes. 0 = never.
  STEP_UP_MINUTES: z.coerce.number().int().min(0).max(720).default(15),
  // Encrypts the secrets of two-step sign-in. Without it nobody can turn two-step sign-in on. Changing it makes
  // every existing secret useless (npm run ops -- disable-mfa).
  MFA_SECRET_KEY: z.string().min(16).optional(),
  INVITATION_TTL_HOURS: z.coerce.number().int().positive().default(72),
  // Proxy addresses whose X-Forwarded-For is trusted (Fastify trustProxy). 'loopback' fits Nginx on the
  // same server; never trust every hop, or client-supplied IPs end up in audit and lockout records.
  TRUST_PROXY: z.string().default('loopback'),
  // SIDH shift codes treated as a third shift (DST only). 3 is certain; 8 (6-month session II) is
  // assumed by analogy with 6/7/8 = 1/2/3 — see docs/OPEN_QUESTIONS.md.
  THIRD_SHIFT_SIDH_CODES: z.string().default('3,8'),
  // Months after the end of training in which a trainee can still sit AITT. 0 = no limit. Goa states 18
  // months; no DGT order was found, so it is off until confirmed — see docs/OPEN_QUESTIONS.md.
  AITT_REGISTRATION_MONTHS: z.coerce.number().int().min(0).default(0),
  // Last week of the training year in which a trainee may change the ITI. 0 = no limit. Confirm with DET that the
  // guideline is still in force — see docs/OPEN_QUESTIONS.md.
  TRANSFER_LAST_WEEK: z.coerce.number().int().min(0).default(25),
  // Update auth_sessions.last_seen_at at most this often per session.
  SESSION_TOUCH_SECONDS: z.coerce.number().int().positive().default(300),
  // Local directory for uploaded documents (never served without an authenticated check).
  UPLOAD_DIR: z.string().default('./uploads'),
  // Public web app origin used in invitation links inside outgoing messages.
  PUBLIC_APP_URL: z.string().url().default('http://localhost:5173'),
  // Outbox worker settings.
  OUTBOX_POLL_SECONDS: z.coerce.number().int().positive().default(15),
  OUTBOX_BATCH_SIZE: z.coerce.number().int().positive().default(20),
  OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  // Optional SMTP relay for email (e.g. smtp://user:pass@smtp.example.in:587).
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default('no-reply@iti-saas-erp.local'),
  // Optional SMS gateway webhook. Receives JSON { to, message, templateCode } with bearer token.
  SMS_WEBHOOK_URL: z.string().url().optional(),
  SMS_WEBHOOK_TOKEN: z.string().optional(),
  // The seller on subscription invoices. Without a GSTIN the platform is not registered, so no GST is added.
  PLATFORM_LEGAL_NAME: z.string().max(200).optional(),
  PLATFORM_ADDRESS: z.string().max(500).optional(),
  PLATFORM_GSTIN: z.string().regex(/^[0-9]{2}[A-Z0-9]{13}$/).optional(),
  // Service code printed on the invoice; ask the accountant which one applies.
  PLATFORM_SAC_CODE: z.string().max(8).optional(),
  // GST allows 16 characters: prefix/26-27/00001.
  PLATFORM_INVOICE_PREFIX: z.string().regex(/^[A-Z]{1,4}$/).default('INV'),
  INVOICE_DUE_DAYS: z.coerce.number().int().min(0).default(15),
  // true: the worker issues the renewal invoice RENEWAL_REMINDER_DAYS before a paid period ends.
  BILLING_AUTO_INVOICE: z.enum(['true', 'false']).default('false'),
  // Platform GST rate used when generating subscription invoices.
  PLATFORM_GST_RATE_PCT: z.coerce.number().min(0).max(28).default(18),
  // Days a paid subscription stays usable after its period ends before it is marked EXPIRED.
  SUBSCRIPTION_GRACE_DAYS: z.coerce.number().int().min(0).default(7),
  // Minutes a password-reset link stays valid.
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().positive().default(60),
  // Reminder is queued this many days before current_period_end.
  RENEWAL_REMINDER_DAYS: z.coerce.number().int().min(1).default(7),
  // Outbox worker interval, and the delay before a failed message is retried (doubles per attempt).
  OUTBOX_RETRY_BASE_SECONDS: z.coerce.number().int().positive().default(60),
  OUTBOX_STALE_SECONDS: z.coerce.number().int().positive().default(600),
  // Development/test only: mark outbox messages SENT without contacting SMTP/SMS.
  OUTBOX_DRY_RUN: z.enum(['true', 'false']).default('false'),
  // Worker loop interval for the combined worker process.
  WORKER_INTERVAL_SECONDS: z.coerce.number().int().positive().default(30),
  // HMAC secret for short-lived signed document URLs.
  FILE_SIGNING_SECRET: z.string().min(16).default(DEV_FILE_SECRET),
  FILE_URL_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  // clamd of ClamAV: a socket path (/var/run/clamav/clamd.ctl) or host:port. Set: every upload is scanned first.
  CLAMAV_ADDRESS: z.string().regex(/^(\/.+|[^:/]+:\d+)$/).optional(),
  // Days that sign-in records, ended sessions and sent messages are kept. 0 = for ever. The Indian rules ask for at
  // least a year of logs (docs/SECURITY.md), and the reminders look back 90 days.
  LOG_RETENTION_DAYS: z.coerce.number().int().refine((days) => days === 0 || days >= 180, 'Use 0 or at least 180').default(400),
  // Maximum uploaded document size in bytes.
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(overrides: Partial<Record<keyof Config, string>> = {}): Config {
  const parsed = schema.safeParse({ ...process.env, ...overrides });
  if (!parsed.success) {
    throw new Error(`Invalid configuration: ${parsed.error.message}`);
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.FILE_SIGNING_SECRET === DEV_FILE_SECRET) {
    // The default is public in the repository: with it anybody could sign links to trainees' documents.
    throw new Error('Invalid configuration: set FILE_SIGNING_SECRET to a long random value in production');
  }
  return parsed.data;
}
