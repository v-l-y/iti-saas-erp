import cors from '@fastify/cors';
import Fastify from 'fastify';
import { registerAuth } from './auth/context.js';
import { authRoutes } from './auth/routes.js';
import { createDatabase, ping } from './db/index.js';
import { errorHandler } from './errors.js';
import { instituteRoutes } from './routes/institutes.js';
import { masterRoutes } from './routes/masters.js';
import { memberRoutes } from './routes/members.js';
import { organizationRoutes } from './routes/organizations.js';
import { setupRoutes } from './routes/setup.js';
export async function buildApp(config, db = createDatabase(config.DATABASE_URL, config.DATABASE_SOCKET)) {
    const app = Fastify({
        logger: config.NODE_ENV === 'test' ? false : { level: 'info', redact: ['req.headers.authorization', 'body.password'] },
        trustProxy: true,
        bodyLimit: 1024 * 1024,
    });
    app.decorate('db', db);
    app.addHook('onClose', async () => db.destroy());
    const origins = config.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
    await app.register(cors, { origin: origins.length ? origins : false, credentials: false });
    app.setErrorHandler(errorHandler);
    registerAuth(app);
    app.get('/health', async () => {
        await ping(app.db);
        return { status: 'ok' };
    });
    authRoutes(app, config);
    organizationRoutes(app, config);
    instituteRoutes(app);
    memberRoutes(app, config);
    masterRoutes(app);
    setupRoutes(app);
    return app;
}
//# sourceMappingURL=app.js.map