import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerAuth } from './auth/context.js';
import { authRoutes } from './auth/routes.js';
import { secondStepRoutes } from './auth/second-step.js';
import type { Config } from './config.js';
import { createDatabase, ping, type Database } from './db/index.js';
import { AppError, errorHandler } from './errors.js';
import { admissionRoutes } from './routes/admissions.js';
import { registerAssessmentRoutes } from './routes/assessment.js';
import { registerAttendanceRoutes } from './routes/attendance.js';
import { registerAuditLogRoutes } from './routes/audit-log.js';
import { registerBillingRoutes } from './routes/billing.js';
import { registerCalendarRoutes } from './routes/calendar.js';
import { registerCertificateRoutes } from './routes/certificates.js';
import { registerComplianceRoutes } from './routes/compliance.js';
import { registerDashboardRoutes } from './routes/dashboard.js';
import { registerExamRoutes } from './routes/exams.js';
import { registerNotificationRoutes } from './routes/notifications.js';
import { registerFeeAccountRoutes } from './routes/fee-accounts.js';
import { registerFeeApprovalRoutes } from './routes/fee-approvals.js';
import { registerFeeCollectionRoutes } from './routes/fee-collections.js';
import { registerFeeReportRoutes } from './routes/fee-reports.js';
import { registerFeeSettlementRoutes } from './routes/fee-settlement.js';
import { registerFeeSetupRoutes } from './routes/fee-setup.js';
import { fileRoutes } from './routes/files.js';
import { instituteRoutes } from './routes/institutes.js';
import { masterRoutes } from './routes/masters.js';
import { memberRoutes } from './routes/members.js';
import { organizationRoutes } from './routes/organizations.js';
import { platformMasterRoutes } from './routes/platform-masters.js';
import { platformStateRoutes } from './routes/platform-states.js';
import { registerPrivacyRoutes } from './routes/privacy.js';
import { registerQualificationRoutes } from './routes/qualifications.js';
import { registerResultRoutes } from './routes/results.js';
import { roleRoutes } from './routes/roles.js';
import { registerSidhTraineeRoutes } from './routes/sidh-trainees.js';
import { setupRoutes } from './routes/setup.js';

export async function buildApp(config: Config, db: Database = createDatabase(config.DATABASE_URL, config.DATABASE_SOCKET)): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: 'info', redact: ['req.headers.authorization', 'body.password'] },
    trustProxy: config.TRUST_PROXY === 'true' ? true : config.TRUST_PROXY,
    bodyLimit: 1024 * 1024,
  });
  app.decorate('db', db);
  app.decorate('subscriptionGraceDays', config.SUBSCRIPTION_GRACE_DAYS);
  app.addHook('onClose', async () => db.destroy());

  const origins = config.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  await app.register(cors, { origin: origins.length ? origins : false, credentials: false });

  if (config.RATE_LIMIT_PER_MINUTE > 0) {
    await app.register(rateLimit, {
      max: config.RATE_LIMIT_PER_MINUTE, timeWindow: 60_000,
      errorResponseBuilder: () => new AppError(429, 'RATE_LIMITED', 'Too many requests. Wait a minute and try again.'),
    });
  }

  app.setErrorHandler(errorHandler);
  registerAuth(app, config);

  app.get('/health', async () => {
    await ping(app.db);
    return { status: 'ok' };
  });

  authRoutes(app, config);
  secondStepRoutes(app, config);
  organizationRoutes(app, config);
  instituteRoutes(app, config);
  memberRoutes(app, config);
  masterRoutes(app);
  platformMasterRoutes(app);
  platformStateRoutes(app);
  setupRoutes(app, config);
  roleRoutes(app);
  admissionRoutes(app, config);
  registerQualificationRoutes(app);
  registerSidhTraineeRoutes(app);
  fileRoutes(app, config);
  registerFeeSetupRoutes(app);
  registerFeeAccountRoutes(app);
  registerFeeCollectionRoutes(app, config);
  registerFeeApprovalRoutes(app);
  registerFeeSettlementRoutes(app);
  registerFeeReportRoutes(app);
  registerAttendanceRoutes(app);
  registerAssessmentRoutes(app);
  registerExamRoutes(app, config);
  registerResultRoutes(app, config);
  registerCertificateRoutes(app, config);
  registerComplianceRoutes(app, config);
  registerBillingRoutes(app, config);
  registerDashboardRoutes(app, config);
  registerNotificationRoutes(app, config);
  registerPrivacyRoutes(app, config);
  registerAuditLogRoutes(app);
  registerCalendarRoutes(app);

  return app;
}
