import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerAuth } from './auth/context.js';
import { authRoutes } from './auth/routes.js';
import type { Config } from './config.js';
import { createDatabase, ping, type Database } from './db/index.js';
import { errorHandler } from './errors.js';
import { instituteRoutes } from './routes/institutes.js';
import { masterRoutes } from './routes/masters.js';
import { memberRoutes } from './routes/members.js';
import { organizationRoutes } from './routes/organizations.js';
import { platformMasterRoutes } from './routes/platform-masters.js';
import { roleRoutes } from './routes/roles.js';
import { setupRoutes } from './routes/setup.js';

export async function buildApp(config: Config, db: Database = createDatabase(config.DATABASE_URL, config.DATABASE_SOCKET)): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: 'info', redact: ['req.headers.authorization', 'body.password'] },
    trustProxy: config.TRUST_PROXY === 'true' ? true : config.TRUST_PROXY,
    bodyLimit: 1024 * 1024,
  });
  app.decorate('db', db);
  app.addHook('onClose', async () => db.destroy());

  const origins = config.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  await app.register(cors, { origin: origins.length ? origins : false, credentials: false });

  app.setErrorHandler(errorHandler);
  registerAuth(app, config);

  app.get('/health', async () => {
    await ping(app.db);
    return { status: 'ok' };
  });

  authRoutes(app, config);
  organizationRoutes(app, config);
  instituteRoutes(app);
  memberRoutes(app, config);
  masterRoutes(app);
  platformMasterRoutes(app);
  setupRoutes(app, config);
  roleRoutes(app);

  return app;
}
