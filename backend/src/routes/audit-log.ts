import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { indianDateOf } from '../dates.js';
import { assertDateRange, authorizeFlexible } from './fees-shared.js';
import { id, isoDate, orgParams } from './params.js';

const auditQuery = z.object({
  institute_id: id.optional(),
  date_from: isoDate.optional(),
  date_to: isoDate.optional(),
  entity_type: z.string().trim().max(60).optional(),
  entity_id: id.optional(),
  outcome: z.enum(['SUCCESS', 'DENIED', 'FAILED']).optional(),
  /** Part of the name of the person who did it, or of the action. */
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** MySQL returns JSON columns parsed, MariaDB as text. */
const json = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);

/** The audit trail, read only: there is no way to change or delete an entry through the API. */
export function registerAuditLogRoutes(app: FastifyInstance): void {
  app.get('/orgs/:orgId/audit-logs', async (request) => {
    const { orgId } = orgParams.parse(request.params);
    const query = auditQuery.parse(request.query);
    const { instituteIds } = await authorizeFlexible(request, orgId, 'audit.view', query.institute_id ?? null);
    assertDateRange(query.date_from, query.date_to);

    let q = app.db
      .selectFrom('audit_logs as a')
      .leftJoin('users as u', 'u.id', 'a.user_id')
      .leftJoin('institutes as i', 'i.id', 'a.institute_id')
      .where('a.organization_id', '=', orgId);
    if (instituteIds) q = q.where('a.institute_id', 'in', instituteIds);
    if (query.date_from) q = q.where(indianDateOf('a.created_at'), '>=', query.date_from);
    if (query.date_to) q = q.where(indianDateOf('a.created_at'), '<=', query.date_to);
    if (query.entity_type) q = q.where('a.entity_type', '=', query.entity_type);
    if (query.entity_id) q = q.where('a.entity_id', '=', query.entity_id);
    if (query.outcome) q = q.where('a.outcome', '=', query.outcome);
    if (query.q) {
      const like = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;
      const [name, action] = [like(query.q), like(query.q.replace(/\s+/g, '_'))];
      q = q.where((eb) => eb.or([eb('u.name', 'like', name), eb('a.action', 'like', action)]));
    }
    const { total } = await q.select(({ fn }) => fn.countAll<number>().as('total')).executeTakeFirstOrThrow();
    const rows = await q
      .select([
        'a.id', 'a.created_at', 'a.action', 'a.entity_type', 'a.entity_id', 'a.outcome', 'a.old_data', 'a.new_data', 'a.ip_address',
        'a.institute_id', 'i.official_name as institute_name', 'u.name as user_name',
      ])
      .orderBy('a.id', 'desc')
      .limit(query.limit)
      .offset(query.offset)
      .execute();
    return { entries: rows.map((r) => ({ ...r, old_data: json(r.old_data), new_data: json(r.new_data) })), total: Number(total) };
  });
}
