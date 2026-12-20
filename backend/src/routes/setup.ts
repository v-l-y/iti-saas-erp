import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import type { Database } from '../db/index.js';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import { inTransaction, insertedId } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { defined, id, instParams, isoDate } from './params.js';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

export const shiftBody = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1).max(60),
  start_time: time,
  end_time: time,
});

const unitFields = {
  cts_trade_id: id,
  shift_id: id,
  sidh_shift_no: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(6), z.literal(7), z.literal(8)]),
  unit_no: z.number().int().min(1).max(40),
  itsu_code: z.string().trim().max(50).nullish(),
  affiliation_body: z.enum(['NCVT', 'SCVT']),
  training_mode: z.enum(['REGULAR', 'DST']).default('REGULAR'),
  affiliation_order_ref: z.string().trim().max(255).nullish(),
  affiliated_from: isoDate.nullish(),
  affiliated_to: isoDate.nullish(),
  sanctioned_seats: z.number().int().min(1).max(60),
};
export const unitBody = z.object(unitFields);
export const unitUpdate = z
  .object({ ...unitFields, status: z.enum(['ACTIVE', 'SUSPENDED', 'DE_AFFILIATED']) })
  .omit({ cts_trade_id: true })
  .partial()
  .strict();

const unitParams = z.object({ orgId: id, instId: id, unitId: id });

type UnitState = {
  cts_trade_id: number;
  sidh_shift_no: number;
  training_mode: 'REGULAR' | 'DST';
  status: 'ACTIVE' | 'SUSPENDED' | 'DE_AFFILIATED';
};

/**
 * Rules shared by create and edit, checked on the unit as it will be after the change:
 * the trade must be active; SIDH shifts 6/7/8 only for 6-month trades; a third shift only in DST
 * (shift codes from THIRD_SHIFT_SIDH_CODES); a de-affiliated unit cannot be revived.
 */
async function validateTradeUnit(db: Database, config: Config, next: UnitState, before?: UnitState) {
  const trade = await db.selectFrom('cts_trades').select(['id', 'duration_months', 'status']).where('id', '=', next.cts_trade_id).executeTakeFirst();
  if (!trade || (trade.status !== 'ACTIVE' && !before)) throw new AppError(422, 'UNKNOWN_TRADE', 'Trade not found or inactive');
  if ([6, 7, 8].includes(next.sidh_shift_no) && trade.duration_months !== 6) {
    throw new AppError(422, 'SHIFT_NOT_ALLOWED', 'SIDH shifts 6, 7, 8 are only for 6-month trades (session II)');
  }
  const thirdShifts = config.THIRD_SHIFT_SIDH_CODES.split(',').map((s) => Number(s.trim())).filter(Boolean);
  if (thirdShifts.includes(next.sidh_shift_no) && next.training_mode !== 'DST') {
    throw new AppError(422, 'THIRD_SHIFT_DST_ONLY', 'A third-shift unit is allowed only in DST mode');
  }
  if (before?.status === 'DE_AFFILIATED' && next.status !== 'DE_AFFILIATED') {
    throw new AppError(422, 'UNIT_DE_AFFILIATED', 'A de-affiliated unit cannot be reactivated; record a new affiliation instead');
  }
}

export function setupRoutes(app: FastifyInstance, config: Config) {
  app.get('/orgs/:orgId/institutes/:instId/shifts', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'setup.view');
    return { shifts: await app.db.selectFrom('shifts').selectAll().where('institute_id', '=', instId).orderBy('code').execute() };
  });

  app.post('/orgs/:orgId/institutes/:instId/shifts', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'setup.manage');
    const body = shiftBody.parse(request.body);
    if (body.end_time <= body.start_time) throw new AppError(422, 'INVALID_TIME', 'Shift must end after it starts');
    const shiftId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(await tx.insertInto('shifts').values({ ...body, organization_id: orgId, institute_id: instId }).executeTakeFirstOrThrow());
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'SHIFT_CREATED', entityType: 'shift', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ shiftId });
  });

  app.get('/orgs/:orgId/institutes/:instId/trade-units', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'setup.view');
    const units = await app.db
      .selectFrom('trade_units as u')
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .innerJoin('shifts as s', (j) => j.onRef('s.id', '=', 'u.shift_id').onRef('s.institute_id', '=', 'u.institute_id'))
      .select([
        'u.id', 'u.cts_trade_id', 't.name as trade_name', 't.trade_type', 't.duration_months',
        'u.shift_id', 's.name as shift_name', 'u.sidh_shift_no', 'u.unit_no', 'u.itsu_code',
        'u.affiliation_body', 'u.training_mode', 'u.affiliation_order_ref', 'u.affiliated_from', 'u.affiliated_to',
        'u.sanctioned_seats', 'u.status',
      ])
      .where('u.institute_id', '=', instId)
      .orderBy('t.name')
      .orderBy('u.sidh_shift_no')
      .orderBy('u.unit_no')
      .execute();
    return { tradeUnits: units };
  });

  /**
   * Add an affiliated trade unit (ITSU). The database refuses a third shift outside DST,
   * unit numbers outside 1–40 and SIDH shift numbers other than 1/2/3/6/7/8.
   */
  app.post('/orgs/:orgId/institutes/:instId/trade-units', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'setup.manage');
    const body = unitBody.parse(request.body);
    await validateTradeUnit(app.db, config, { cts_trade_id: body.cts_trade_id, sidh_shift_no: body.sidh_shift_no, training_mode: body.training_mode, status: 'ACTIVE' });
    const unitId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(await tx.insertInto('trade_units').values({ ...body, organization_id: orgId, institute_id: instId }).executeTakeFirstOrThrow());
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'TRADE_UNIT_CREATED', entityType: 'trade_unit', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ tradeUnitId: unitId });
  });

  app.patch('/orgs/:orgId/institutes/:instId/trade-units/:unitId', async (request) => {
    const { orgId, instId, unitId } = unitParams.parse(request.params);
    await authorize(request, orgId, instId, 'setup.manage');
    const changes = defined(unitUpdate.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('trade_units').selectAll().where('id', '=', unitId).where('institute_id', '=', instId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Trade unit');
      const current: UnitState = { cts_trade_id: Number(before.cts_trade_id), sidh_shift_no: before.sidh_shift_no, training_mode: before.training_mode, status: before.status };
      await validateTradeUnit(tx, config, { ...current, ...changes } as UnitState, current);
      await tx.updateTable('trade_units').set(changes).where('id', '=', unitId).where('institute_id', '=', instId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'TRADE_UNIT_UPDATED', entityType: 'trade_unit', entityId: unitId, oldData: before, newData: changes });
    });
    return { ok: true };
  });
}
