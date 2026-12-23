import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { requirePlatformAdmin, requireUser } from '../auth/context.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { defined, id } from './params.js';

const text = (max: number) => z.string().trim().min(1).max(max).nullable();
export const statePolicyBody = z.object({
  authority_name: text(200),
  portal_url: z.url({ protocol: /^https?$/ }).max(255).nullable(),
  counselling_name: text(60),
  domicile_rule: z.enum(['NOT_SET', 'NOT_REQUIRED', 'CERTIFICATE', 'COUNSELLING_SEATS']),
  medical_rule: z.enum(['NOT_SET', 'NOT_REQUIRED', 'GOVT_ITI', 'ALL_ITI']),
  dst_min_age_years: z.number().int().min(14).max(40).nullable(),
  caution_money_rule: z.enum(['NOT_SET', 'ON_LEAVING', 'AFTER_COMPLETION']),
  notes: text(1000),
  source_reference: z.string().trim().min(3).max(500),
}).strict();

const listCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,19}$/);
const listName = z.string().trim().min(2).max(100);
const sidhCategory = z.enum(['GENERAL', 'OBC', 'SC', 'ST']);
export const categoryBody = z.object({ state_id: id, code: listCode, name: listName, sidh_category: sidhCategory }).strict();
export const categoryUpdate = z.object({ name: listName, sidh_category: sidhCategory }).partial().strict();
export const quotaBody = z.object({ state_id: id, code: listCode, name: listName, is_disability: z.boolean().default(false) }).strict();
export const quotaUpdate = z.object({ name: listName, is_disability: z.boolean() }).partial().strict();
const lgdCode = z.number().int().min(1).max(65_535).nullish();
export const districtBody = z.object({ state_id: id, name: listName, lgd_code: lgdCode }).strict();
export const districtUpdate = z.object({ name: listName, lgd_code: lgdCode }).partial().strict();
export const tradeExceptionBody = z.object({
  min_age_years: z.number().int().min(14).max(40).nullable(),
  min_qualification: z.enum(['8TH', '10TH', '12TH']).nullable(),
  science_required: z.boolean(),
  source_reference: z.string().trim().min(3).max(255),
}).strict();

const stateParams = z.object({ stateId: id });
const rowParams = z.object({ rowId: id });
const exceptionParams = z.object({ stateId: id, tradeId: id });
const stateQuery = z.object({ state_id: id });

async function assertState(db: Database | Tx, stateId: number): Promise<void> {
  if (!(await db.selectFrom('states').select('id').where('id', '=', stateId).executeTakeFirst())) throw new AppError(422, 'UNKNOWN_STATE', 'State not found');
}

/** The rules of each State and UT: how it admits, its seat categories and quotas, its districts, exceptions for trades. */
export function platformStateRoutes(app: FastifyInstance) {
  /** For the admission screens of an institute. null: no rule of this State is known. */
  app.get('/masters/admission-policy', async (request) => {
    requireUser(request);
    const { state_id } = stateQuery.parse(request.query);
    const state = await app.db.selectFrom('states').select(['id', 'code', 'name']).where('id', '=', state_id).executeTakeFirst();
    if (!state) throw notFound('State');
    return { state, policy: (await app.db.selectFrom('state_admission_policies').selectAll().where('state_id', '=', state_id).executeTakeFirst()) ?? null };
  });

  app.get('/masters/horizontal-quotas', async (request) => {
    requireUser(request);
    const { state_id } = stateQuery.parse(request.query);
    const quotas = await app.db.selectFrom('horizontal_quotas').select(['id', 'state_id', 'code', 'name', 'is_disability'])
      .where((eb) => eb.or([eb('state_id', 'is', null), eb('state_id', '=', state_id)])).orderBy('name').execute();
    return { quotas: quotas.map((q) => ({ ...q, is_disability: Boolean(q.is_disability) })) };
  });

  /** Every State with what is known about it, so the platform team sees what is still to be entered. */
  app.get('/platform/states', async (request) => {
    requirePlatformAdmin(request);
    const [states, districts, institutes, years] = await Promise.all([
      app.db.selectFrom('states as s').leftJoin('state_admission_policies as p', 'p.state_id', 's.id').select(['s.id', 's.code', 's.name', 'p.source_reference']).orderBy('s.name').execute(),
      app.db.selectFrom('districts').select('state_id').select(({ fn }) => fn.countAll<string>().as('n')).groupBy('state_id').execute(),
      app.db.selectFrom('institutes').select('state_id').select(({ fn }) => fn.countAll<string>().as('n')).groupBy('state_id').execute(),
      app.db.selectFrom('state_reservation_rules').select('state_id').select(({ fn }) => fn.max('admission_year').as('year')).groupBy('state_id').execute(),
    ]);
    const count = (rows: { state_id: number; n: string }[], stateId: number) => Number(rows.find((r) => r.state_id === stateId)?.n ?? 0);
    return {
      states: states.map((s) => ({
        id: s.id, code: s.code, name: s.name, has_policy: s.source_reference !== null,
        districts: count(districts, s.id), institutes: count(institutes, s.id),
        reservation_year: years.find((y) => y.state_id === s.id)?.year ?? null,
      })),
    };
  });

  app.put('/platform/states/:stateId/policy', async (request) => {
    requirePlatformAdmin(request);
    const { stateId } = stateParams.parse(request.params);
    const body = statePolicyBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      await assertState(tx, stateId);
      const before = await tx.selectFrom('state_admission_policies').selectAll().where('state_id', '=', stateId).forUpdate().executeTakeFirst();
      await tx.insertInto('state_admission_policies').values({ state_id: stateId, ...body }).onDuplicateKeyUpdate(body).execute();
      await audit(tx, request, { action: 'STATE_POLICY_SAVED', entityType: 'state_admission_policy', entityId: stateId, oldData: before ?? null, newData: body });
    });
    return { ok: true };
  });

  // — Seat categories and quotas. The code never changes: admissions and percentages refer to it. —
  app.post('/platform/reservation-categories', async (request, reply) => {
    requirePlatformAdmin(request);
    const body = categoryBody.parse(request.body);
    const categoryId = await inTransaction(app.db, async (tx) => {
      await assertState(tx, body.state_id);
      const newId = insertedId(await tx.insertInto('reservation_categories').values(body).executeTakeFirstOrThrow());
      await audit(tx, request, { action: 'RESERVATION_CATEGORY_CREATED', entityType: 'reservation_category', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ categoryId });
  });

  app.patch('/platform/reservation-categories/:rowId', async (request) => {
    requirePlatformAdmin(request);
    const { rowId } = rowParams.parse(request.params);
    const changes = defined(categoryUpdate.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('reservation_categories').selectAll().where('id', '=', rowId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Reservation category');
      await tx.updateTable('reservation_categories').set(changes).where('id', '=', rowId).execute();
      await audit(tx, request, { action: 'RESERVATION_CATEGORY_UPDATED', entityType: 'reservation_category', entityId: rowId, oldData: before, newData: changes });
    });
    return { ok: true };
  });

  app.post('/platform/horizontal-quotas', async (request, reply) => {
    requirePlatformAdmin(request);
    const body = quotaBody.parse(request.body);
    const quotaId = await inTransaction(app.db, async (tx) => {
      await assertState(tx, body.state_id);
      const newId = insertedId(await tx.insertInto('horizontal_quotas').values({ ...body, is_disability: body.is_disability ? 1 : 0 }).executeTakeFirstOrThrow());
      await audit(tx, request, { action: 'HORIZONTAL_QUOTA_CREATED', entityType: 'horizontal_quota', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ quotaId });
  });

  app.patch('/platform/horizontal-quotas/:rowId', async (request) => {
    requirePlatformAdmin(request);
    const { rowId } = rowParams.parse(request.params);
    const { is_disability, ...rest } = quotaUpdate.parse(request.body);
    const changes = defined({ ...rest, is_disability: is_disability === undefined ? undefined : is_disability ? 1 : 0 });
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('horizontal_quotas').selectAll().where('id', '=', rowId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Horizontal quota');
      await tx.updateTable('horizontal_quotas').set(changes).where('id', '=', rowId).execute();
      await audit(tx, request, { action: 'HORIZONTAL_QUOTA_UPDATED', entityType: 'horizontal_quota', entityId: rowId, oldData: before, newData: changes });
    });
    return { ok: true };
  });

  // — Districts: States create and rename them; the LGD code stays —
  app.post('/platform/districts', async (request, reply) => {
    requirePlatformAdmin(request);
    const body = districtBody.parse(request.body);
    const districtId = await inTransaction(app.db, async (tx) => {
      await assertState(tx, body.state_id);
      const newId = insertedId(await tx.insertInto('districts').values(body).executeTakeFirstOrThrow());
      await audit(tx, request, { action: 'DISTRICT_CREATED', entityType: 'district', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ districtId });
  });

  app.patch('/platform/districts/:rowId', async (request) => {
    requirePlatformAdmin(request);
    const { rowId } = rowParams.parse(request.params);
    const changes = defined(districtUpdate.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('districts').selectAll().where('id', '=', rowId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('District');
      await tx.updateTable('districts').set(changes).where('id', '=', rowId).execute();
      await audit(tx, request, { action: 'DISTRICT_UPDATED', entityType: 'district', entityId: rowId, oldData: before, newData: changes });
    });
    return { ok: true };
  });

  // — Trades for which a State asks for more than DGT —
  app.get('/platform/states/:stateId/trade-exceptions', async (request) => {
    requirePlatformAdmin(request);
    const { stateId } = stateParams.parse(request.params);
    const rows = await app.db.selectFrom('state_trade_eligibility as e').innerJoin('cts_trades as t', 't.id', 'e.cts_trade_id')
      .select(['e.cts_trade_id', 't.name as trade_name', 'e.min_age_years', 'e.min_qualification', 'e.science_required', 'e.source_reference'])
      .where('e.state_id', '=', stateId).orderBy('t.name').execute();
    return { exceptions: rows.map((r) => ({ ...r, science_required: Boolean(r.science_required) })) };
  });

  app.put('/platform/states/:stateId/trade-exceptions/:tradeId', async (request) => {
    requirePlatformAdmin(request);
    const { stateId, tradeId } = exceptionParams.parse(request.params);
    const body = tradeExceptionBody.parse(request.body);
    if (body.min_age_years === null && body.min_qualification === null && !body.science_required) throw new AppError(422, 'EMPTY_EXCEPTION', 'Enter an age, a qualification or the Science rule for this trade');
    await inTransaction(app.db, async (tx) => {
      await assertState(tx, stateId);
      if (!(await tx.selectFrom('cts_trades').select('id').where('id', '=', tradeId).executeTakeFirst())) throw new AppError(422, 'UNKNOWN_TRADE', 'Trade not found');
      const before = await tx.selectFrom('state_trade_eligibility').selectAll().where('state_id', '=', stateId).where('cts_trade_id', '=', tradeId).forUpdate().executeTakeFirst();
      const row = { ...body, science_required: body.science_required ? 1 : 0 };
      await tx.insertInto('state_trade_eligibility').values({ state_id: stateId, cts_trade_id: tradeId, ...row }).onDuplicateKeyUpdate(row).execute();
      await audit(tx, request, { action: 'STATE_TRADE_EXCEPTION_SAVED', entityType: 'state_trade_eligibility', entityId: tradeId, oldData: before ?? null, newData: { state_id: stateId, ...body } });
    });
    return { ok: true };
  });

  app.delete('/platform/states/:stateId/trade-exceptions/:tradeId', async (request, reply) => {
    requirePlatformAdmin(request);
    const { stateId, tradeId } = exceptionParams.parse(request.params);
    await inTransaction(app.db, async (tx) => {
      const before = await tx.selectFrom('state_trade_eligibility').selectAll().where('state_id', '=', stateId).where('cts_trade_id', '=', tradeId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Trade exception');
      await tx.deleteFrom('state_trade_eligibility').where('state_id', '=', stateId).where('cts_trade_id', '=', tradeId).execute();
      await audit(tx, request, { action: 'STATE_TRADE_EXCEPTION_REMOVED', entityType: 'state_trade_eligibility', entityId: tradeId, oldData: before });
    });
    return reply.status(204).send();
  });
}
