import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import type { Config } from '../config.js';
import { inTransaction } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { channelConfigured } from '../services/notifications.js';
import { id, instParams } from './params.js';

const RULES = {
  FEE_DUE: { channel: 'SMS', every_days: 15 },
  COMPLIANCE_DIGEST: { channel: 'EMAIL', every_days: 7 },
} as const;
const CHANNELS = ['EMAIL', 'SMS', 'WHATSAPP'] as const;
const ruleCode = z.enum(['FEE_DUE', 'COMPLIANCE_DIGEST']);

export const notificationRuleBody = z.object({
  is_enabled: z.boolean(),
  channel: z.enum(CHANNELS),
  language: z.enum(['en', 'hi']),
  every_days: z.number().int().min(7).max(90),
}).strict();

/** Enough to recognise a person, not enough to collect contact data. */
const mask = (to: string) => (to.includes('@') ? to.replace(/^(.).*(@.*)$/, '$1***$2') : `******${to.slice(-4)}`);

export function registerNotificationRoutes(app: FastifyInstance, config: Config): void {
  app.get('/orgs/:orgId/institutes/:instId/notifications', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'setup.view');
    const rows = await app.db.selectFrom('institute_notification_rules').select(['rule_code', 'is_enabled', 'channel', 'language', 'every_days', 'last_run_on']).where('institute_id', '=', instId).execute();
    const rules = ruleCode.options.map((code) => {
      const row = rows.find((r) => r.rule_code === code);
      return row ? { ...row, is_enabled: Boolean(row.is_enabled) } : { rule_code: code, is_enabled: false, ...RULES[code], language: 'hi' as const, last_run_on: null };
    });
    const messages = await app.db.selectFrom('notification_outbox').select(['id', 'template_code', 'channel', 'recipient', 'status', 'attempts', 'last_error', 'created_at', 'sent_at'])
      .where('organization_id', '=', orgId).where('institute_id', '=', instId).where('template_code', 'in', ruleCode.options).orderBy('id', 'desc').limit(100).execute();
    return {
      rules,
      channels: CHANNELS.filter((c) => channelConfigured(config, c)),
      messages: messages.map((m) => ({ ...m, recipient: mask(m.recipient) })),
    };
  });

  app.put('/orgs/:orgId/institutes/:instId/notifications/rules/:ruleCode', async (request) => {
    const { orgId, instId, ruleCode: code } = instParams.extend({ ruleCode }).parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'setup.manage');
    const body = notificationRuleBody.parse(request.body);
    if (body.is_enabled && !channelConfigured(config, body.channel)) {
      throw new AppError(422, 'CHANNEL_NOT_CONFIGURED', 'This kind of message is not set up on the server yet; ask the platform team', { channel: body.channel });
    }
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('institute_notification_rules').select(['is_enabled', 'channel', 'language', 'every_days']).where('institute_id', '=', instId).where('rule_code', '=', code).forUpdate().executeTakeFirst();
      const values = { ...body, is_enabled: Number(body.is_enabled), updated_by: user.id };
      await tx.insertInto('institute_notification_rules').values({ ...values, organization_id: orgId, institute_id: instId, rule_code: code }).onDuplicateKeyUpdate(values).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'NOTIFICATION_RULE_CHANGED', entityType: 'institute_notification_rule', entityId: instId, oldData: before ?? null, newData: { rule_code: code, ...body } });
    });
    return { ok: true };
  });

  /** Try a message again that could not be delivered, for example after the provider was down. */
  app.post('/orgs/:orgId/institutes/:instId/notifications/messages/:messageId/retry', async (request) => {
    const { orgId, instId, messageId } = instParams.extend({ messageId: id }).parse(request.params);
    await authorize(request, orgId, instId, 'setup.manage');
    await inTransaction(app.db, async (tx) => {
      const message = await tx.selectFrom('notification_outbox').select(['status', 'template_code']).where('id', '=', messageId).where('organization_id', '=', orgId).where('institute_id', '=', instId).where('template_code', 'in', ruleCode.options).forUpdate().executeTakeFirst();
      if (!message) throw notFound('Message');
      if (message.status !== 'FAILED') throw new AppError(422, 'INVALID_STATUS', 'This is not possible in the present status', { status: message.status });
      await tx.updateTable('notification_outbox').set({ status: 'PENDING', attempts: 0, last_error: null, send_after: sql<Date>`UTC_TIMESTAMP()` }).where('id', '=', messageId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'NOTIFICATION_RETRIED', entityType: 'notification', entityId: messageId });
    });
    return { ok: true };
  });
}
