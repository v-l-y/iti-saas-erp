import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import type { Config } from '../config.js';
import type { Database } from '../db/index.js';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import { inTransaction, insertedId } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { indianDate } from '../dates.js';
import { reservationByTrade } from '../services/admission-rules.js';
import { thirdShiftCodes } from '../services/compliance.js';
import { defined, id, instParams, isoDate } from './params.js';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

export const shiftBody = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1).max(60),
  start_time: time,
  end_time: time,
});

const trainingMode = z.enum(['REGULAR', 'DST']);

const unitFields = {
  cts_trade_id: id,
  shift_id: id,
  sidh_shift_no: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(6), z.literal(7), z.literal(8)]),
  unit_no: z.number().int().min(1).max(40),
  itsu_code: z.string().trim().max(50).nullish(),
  affiliation_body: z.enum(['NCVT', 'SCVT']),
  training_mode: trainingMode,
  affiliation_order_ref: z.string().trim().max(255).nullish(),
  affiliated_from: isoDate.nullish(),
  affiliated_to: isoDate.nullish(),
  sanctioned_seats: z.number().int().min(1).max(60),
};
// Only creation defaults training_mode. Applying a default inside the partial update schema
// would silently turn every DST unit into a regular one on an unrelated PATCH.
export const unitBody = z.object({ ...unitFields, training_mode: trainingMode.default('REGULAR') });
export const unitUpdate = z
  .object({ ...unitFields, status: z.enum(['ACTIVE', 'SUSPENDED', 'DE_AFFILIATED']) })
  .omit({ cts_trade_id: true })
  .partial()
  .strict();

const unitParams = z.object({ orgId: id, instId: id, unitId: id });

/** SIDH seat matrix of one academic session: seats and approved instructors for each trade unit. */
export const seatMatrixBody = z.object({
  academic_session_id: id,
  rows: z
    .array(
      z.object({
        trade_unit_id: id,
        seats_in_matrix: z.number().int().min(0).max(60),
        mapped_instructors: z.number().int().min(0).max(20),
      }),
    )
    .max(200),
});

const sessionQuery = z.object({ session_id: id.optional() });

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
  // Lock the trade row so a concurrent platform edit of duration/status cannot invalidate the unit.
  const trade = await db.selectFrom('cts_trades').select(['id', 'duration_months', 'status']).where('id', '=', next.cts_trade_id).forUpdate().executeTakeFirst();
  if (!trade || (trade.status !== 'ACTIVE' && !before)) throw new AppError(422, 'UNKNOWN_TRADE', 'Trade not found or inactive');
  if ([6, 7, 8].includes(next.sidh_shift_no) && trade.duration_months !== 6) {
    throw new AppError(422, 'SHIFT_NOT_ALLOWED', 'SIDH shifts 6, 7, 8 are only for 6-month trades (session II)');
  }
  if (thirdShiftCodes(config).includes(next.sidh_shift_no) && next.training_mode !== 'DST') {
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
      .select((eb) => eb.selectFrom('instructor_assignments as a')
        .innerJoin('staff_members as m', (j) => j.onRef('m.institute_id', '=', 'a.institute_id').onRef('m.id', '=', 'a.staff_member_id'))
        .select(({ fn }) => fn.count<number>('a.staff_member_id').distinct().as('n'))
        .whereRef('a.trade_unit_id', '=', 'u.id').where('a.nims_mapping_status', '=', 'MAPPED').where('m.status', '=', 'ACTIVE')
        .where((w) => w.or([w('a.assigned_to', 'is', null), w('a.assigned_to', '>=', indianDate())]))
        .as('nims_mapped_instructors'))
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
    const unitId = await inTransaction(app.db, async (tx) => {
      await validateTradeUnit(tx, config, { cts_trade_id: body.cts_trade_id, sidh_shift_no: body.sidh_shift_no, training_mode: body.training_mode, status: 'ACTIVE' });
      const newId = insertedId(await tx.insertInto('trade_units').values({ ...body, organization_id: orgId, institute_id: instId }).executeTakeFirstOrThrow());
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'TRADE_UNIT_CREATED', entityType: 'trade_unit', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ tradeUnitId: unitId });
  });

  app.get('/orgs/:orgId/institutes/:instId/seat-matrix', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'setup.view');
    const { session_id } = sessionQuery.parse(request.query);
    let q = app.db
      .selectFrom('trade_unit_seat_matrix as m')
      .innerJoin('trade_units as u', 'u.id', 'm.trade_unit_id')
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .innerJoin('shifts as s', 's.id', 'u.shift_id')
      .select([
        'm.id', 'm.trade_unit_id', 'm.academic_session_id', 'm.seats_in_matrix', 'm.mapped_instructors',
        'm.source', 'm.captured_at', 't.name as trade_name', 'u.unit_no', 'u.sidh_shift_no',
        'u.sanctioned_seats', 's.name as shift_name',
      ])
      .where('m.institute_id', '=', instId)
      .orderBy('t.name')
      .orderBy('u.sidh_shift_no')
      .orderBy('u.unit_no');
    if (session_id) q = q.where('m.academic_session_id', '=', session_id);
    return { seatMatrix: await q.execute() };
  });

  /** Seats of each trade by reservation category, against the admissions that hold a seat. */
  app.get('/orgs/:orgId/institutes/:instId/seat-reservation', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'setup.view');
    const { session_id } = z.object({ session_id: id }).parse(request.query);
    return reservationByTrade(app.db, instId, session_id);
  });

  /**
   * Replace the seat matrix of one session. The API refuses a unit of another institute, two rows for
   * one unit, seats above the sanctioned seats, and seats without an approved instructor.
   */
  app.put('/orgs/:orgId/institutes/:instId/seat-matrix', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'setup.manage');
    const body = seatMatrixBody.parse(request.body);
    const session = await app.db
      .selectFrom('academic_sessions')
      .select('id')
      .where('id', '=', body.academic_session_id)
      .executeTakeFirst();
    if (!session) throw new AppError(422, 'UNKNOWN_SESSION', 'Academic session not found');

    const units = await app.db.selectFrom('trade_units').select(['id', 'sanctioned_seats']).where('institute_id', '=', instId).execute();
    const sanctioned = new Map(units.map((u) => [Number(u.id), u.sanctioned_seats]));
    const seen = new Set<number>();
    for (const row of body.rows) {
      if (seen.has(row.trade_unit_id)) throw new AppError(422, 'DUPLICATE_UNIT', 'One row for each trade unit');
      seen.add(row.trade_unit_id);
      const seats = sanctioned.get(row.trade_unit_id);
      if (seats === undefined) throw new AppError(422, 'UNKNOWN_TRADE_UNIT', 'Trade unit not found in this institute');
      if (row.seats_in_matrix > seats) {
        throw new AppError(422, 'MATRIX_ABOVE_SANCTIONED', 'Seats in the matrix cannot be more than the sanctioned seats', { sanctioned_seats: seats });
      }
      if (row.seats_in_matrix > 0 && row.mapped_instructors < 1) {
        throw new AppError(422, 'MATRIX_NO_INSTRUCTOR', 'Seats in the matrix need at least one approved instructor');
      }
    }

    await inTransaction(app.db, async (tx) => {
      await tx
        .deleteFrom('trade_unit_seat_matrix')
        .where('institute_id', '=', instId)
        .where('academic_session_id', '=', body.academic_session_id)
        .execute();
      if (body.rows.length > 0) {
        await tx
          .insertInto('trade_unit_seat_matrix')
          .values(
            body.rows.map((row) => ({
              organization_id: orgId,
              institute_id: instId,
              trade_unit_id: row.trade_unit_id,
              academic_session_id: body.academic_session_id,
              seats_in_matrix: row.seats_in_matrix,
              mapped_instructors: row.mapped_instructors,
              source: 'MANUAL_ENTRY' as const,
              captured_at: sql<Date>`UTC_TIMESTAMP()`,
              captured_by: user.id,
            })),
          )
          .execute();
      }
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'SEAT_MATRIX_SAVED',
        entityType: 'trade_unit_seat_matrix', newData: body,
      });
    });
    return { ok: true, saved: body.rows.length };
  });

  app.patch('/orgs/:orgId/institutes/:instId/trade-units/:unitId', async (request) => {
    const { orgId, instId, unitId } = unitParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'setup.manage');
    const changes = defined(unitUpdate.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('trade_units').selectAll().where('id', '=', unitId).where('institute_id', '=', instId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Trade unit');
      const current: UnitState = { cts_trade_id: Number(before.cts_trade_id), sidh_shift_no: before.sidh_shift_no, training_mode: before.training_mode, status: before.status };
      await validateTradeUnit(tx, config, { ...current, ...changes } as UnitState, current);
      if (changes.status && changes.status !== before.status) {
        // Suspension and de-affiliation come by an order; the history keeps which one.
        if (!changes.affiliation_order_ref) throw new AppError(422, 'ORDER_REQUIRED', 'Enter the number and date of the order');
        await tx.insertInto('trade_unit_affiliation_history').values({ organization_id: orgId, institute_id: instId, trade_unit_id: unitId, previous_status: before.status, new_status: changes.status, affiliation_order_ref: changes.affiliation_order_ref, effective_date: indianDate(), changed_by: user.id }).execute();
      }
      await tx.updateTable('trade_units').set(changes).where('id', '=', unitId).where('institute_id', '=', instId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'TRADE_UNIT_UPDATED', entityType: 'trade_unit', entityId: unitId, oldData: before, newData: changes });
    });
    return { ok: true };
  });
}
