import type { FastifyRequest } from 'fastify';
import type { Database, Tx } from './db/index.js';

export interface AuditEntry {
  organizationId?: number | null;
  instituteId?: number | null;
  action: string;
  entityType?: string;
  entityId?: number;
  outcome?: 'SUCCESS' | 'DENIED' | 'FAILED';
  oldData?: unknown;
  newData?: unknown;
}

/** Append-only audit trail. Call inside the same transaction as the change it records. */
export async function audit(db: Database | Tx, request: FastifyRequest, entry: AuditEntry): Promise<void> {
  await db
    .insertInto('audit_logs')
    .values({
      organization_id: entry.organizationId ?? null,
      institute_id: entry.instituteId ?? null,
      user_id: request.user?.id ?? null,
      action: entry.action,
      entity_type: entry.entityType ?? null,
      entity_id: entry.entityId ?? null,
      outcome: entry.outcome ?? 'SUCCESS',
      old_data: entry.oldData === undefined ? null : JSON.stringify(entry.oldData),
      new_data: entry.newData === undefined ? null : JSON.stringify(entry.newData),
      ip_address: request.ip?.slice(0, 45) ?? null,
      user_agent: request.headers['user-agent']?.slice(0, 255) ?? null,
      request_id: String(request.id).slice(0, 36),
    })
    .execute();
}
