import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { validateNormativeCap, type Money } from '../services/fees.js';
import { authorizeFlexible, moneyString, positiveAmount } from './fees-shared.js';
import { defined, id, instParams, isoDate } from './params.js';

const itemBody = z.object({
  fee_head_id: id,
  course_year: z.union([z.literal(1), z.literal(2)]),
  amount: positiveAmount,
});

const structureFields = {
  cts_trade_id: id,
  reservation_category_id: id.nullish(),
  structure_code: z.string().trim().min(2).max(50),
  structure_name: z.string().trim().min(2).max(150),
  effective_from: isoDate,
  effective_to: isoDate.nullish(),
  items: z.array(itemBody).min(1).max(100),
};

export const feeHeadBody = z.object({
  head_code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/i, 'Use letters, digits, - or _').transform((v) => v.toUpperCase()),
  head_name: z.string().trim().min(2).max(150),
  is_refundable: z.boolean().optional(),
  sort_order: z.number().int().min(0).max(32767).optional(),
});
export const feeHeadUpdate = z
  .object({
    head_code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/i, 'Use letters, digits, - or _').transform((v) => v.toUpperCase()),
    head_name: z.string().trim().min(2).max(150),
    is_refundable: z.boolean(),
    sort_order: z.number().int().min(0).max(32767),
    status: z.enum(['ACTIVE', 'INACTIVE']),
  })
  .partial()
  .strict();

export const feeStructureBody = z.object({
  ...structureFields,
  version_no: z.number().int().min(1).max(9999).optional(),
});
export const feeStructureUpdate = z
  .object({
    cts_trade_id: id,
    reservation_category_id: id.nullish(),
    structure_code: z.string().trim().min(2).max(50),
    structure_name: z.string().trim().min(2).max(150),
    effective_from: isoDate,
    effective_to: isoDate.nullish(),
    version_no: z.number().int().min(1).max(9999),
    items: z.array(itemBody).min(1).max(100),
  })
  .partial()
  .strict();
export const feeStructureCopyBody = z.object({
  institute_id: id.nullish(),
  reservation_category_id: id.nullish(),
  structure_code: z.string().trim().min(2).max(50).optional(),
  structure_name: z.string().trim().min(2).max(150).optional(),
  effective_from: isoDate.optional(),
  effective_to: isoDate.nullish(),
});

const headParams = z.object({ orgId: id, headId: id });
const structureParams = z.object({ orgId: id, structureId: id });
const nestedStructureParams = z.object({ orgId: id, instId: id, structureId: id });
const headQuery = z.object({ status: z.enum(['ACTIVE', 'INACTIVE']).optional(), institute_id: id.optional() });
const structureQuery = z.object({
  institute_id: id.optional(),
  cts_trade_id: id.optional(),
  reservation_category_id: id.optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'INACTIVE']).optional(),
  include_inactive: z.enum(['true', 'false']).optional(),
});

type ItemInput = { fee_head_id: number; course_year: 1 | 2; amount: number };

async function resolveStructureScope(db: Database | Tx, orgId: number, instId: number | null): Promise<{ stateId: number | null }> {
  if (instId === null) return { stateId: null };
  const inst = await db
    .selectFrom('institutes')
    .select(['id', 'state_id'])
    .where('organization_id', '=', orgId)
    .where('id', '=', instId)
    .executeTakeFirst();
  if (!inst) throw new AppError(422, 'UNKNOWN_INSTITUTE', 'Institute not found in this organization');
  return { stateId: Number(inst.state_id) };
}

async function validateStructureChildren(
  db: Database | Tx,
  input: {
    orgId: number;
    instId: number | null;
    tradeId: number;
    categoryId: number | null;
    effectiveFrom: string;
    effectiveTo: string | null;
    items: ItemInput[];
  },
): Promise<void> {
  if (input.effectiveTo !== null && input.effectiveTo < input.effectiveFrom) {
    throw new AppError(422, 'INVALID_EFFECTIVE_DATES', 'effective_to must be on or after effective_from', { constraint: 'chk_fs_dates' });
  }
  const trade = await db
    .selectFrom('cts_trades')
    .select(['id', 'status', 'name'])
    .where('id', '=', input.tradeId)
    .executeTakeFirst();
  if (!trade || trade.status !== 'ACTIVE') {
    throw new AppError(422, 'UNKNOWN_TRADE', 'Trade not found or inactive');
  }

  const scope = await resolveStructureScope(db, input.orgId, input.instId);
  if (input.categoryId !== null) {
    const category = await db
      .selectFrom('reservation_categories')
      .select(['id', 'state_id'])
      .where('id', '=', input.categoryId)
      .executeTakeFirst();
    if (!category) throw new AppError(422, 'UNKNOWN_CATEGORY', 'Reservation category not found');
    if (scope.stateId !== null && category.state_id !== null && Number(category.state_id) !== scope.stateId) {
      throw new AppError(422, 'INVALID_CATEGORY', 'Reservation category does not belong to the institute state');
    }
  }

  const seen = new Set<string>();
  const headIds = [...new Set(input.items.map((i) => i.fee_head_id))];
  const heads = await db
    .selectFrom('fee_heads')
    .select(['id', 'status', 'head_name'])
    .where('organization_id', '=', input.orgId)
    .where('id', 'in', headIds)
    .execute();
  const headMap = new Map(heads.map((h) => [Number(h.id), h]));
  for (const item of input.items) {
    const key = `${item.course_year}:${item.fee_head_id}`;
    if (seen.has(key)) {
      throw new AppError(422, 'DUPLICATE_STRUCTURE_ITEM', 'One item per fee head and course year', { key: 'uq_fsi' });
    }
    seen.add(key);
    const head = headMap.get(item.fee_head_id);
    if (!head) throw new AppError(422, 'UNKNOWN_FEE_HEAD', 'Fee head not found in this organization', { fee_head_id: item.fee_head_id });
    if (head.status !== 'ACTIVE') {
      throw new AppError(422, 'FEE_HEAD_INACTIVE', 'Fee head is inactive', { fee_head_id: item.fee_head_id });
    }
  }

  await validateNormativeCap(db, {
    orgId: input.orgId,
    instId: input.instId,
    tradeId: input.tradeId,
    effectiveFrom: input.effectiveFrom,
    items: input.items.map((i) => ({ course_year: i.course_year, amount: i.amount as Money })),
  });
}

async function nextVersion(
  db: Database | Tx,
  input: { orgId: number; instId: number | null; tradeId: number; categoryId: number | null },
): Promise<number> {
  const row = await db
    .selectFrom('fee_structures')
    .select(({ fn }) => fn.max<number>('version_no').as('v'))
    .where('organization_id', '=', input.orgId)
    .where('scope_institute_id', '=', input.instId ?? 0)
    .where('cts_trade_id', '=', input.tradeId)
    .where('scope_category_id', '=', input.categoryId ?? 0)
    .executeTakeFirst();
  return Number(row?.v ?? 0) + 1;
}

async function insertStructureItems(
  tx: Tx,
  orgId: number,
  structureId: number,
  items: ItemInput[],
): Promise<void> {
  await tx
    .insertInto('fee_structure_items')
    .values(
      items.map((item) => ({
        organization_id: orgId,
        fee_structure_id: structureId,
        fee_head_id: item.fee_head_id,
        course_year: item.course_year,
        amount: moneyString(item.amount),
      })),
    )
    .execute();
}

async function loadStructure(db: Database | Tx, orgId: number, structureId: number, lock = false) {
  let q = db
    .selectFrom('fee_structures')
    .selectAll()
    .where('organization_id', '=', orgId)
    .where('id', '=', structureId);
  if (lock) q = q.forUpdate();
  const row = await q.executeTakeFirst();
  if (!row) throw notFound('Fee structure');
  return row;
}

async function structureDetail(db: Database | Tx, orgId: number, structureId: number) {
  const structure = await db
    .selectFrom('fee_structures as fs')
    .innerJoin('cts_trades as t', 't.id', 'fs.cts_trade_id')
    .leftJoin('institutes as i', (j) => j.onRef('i.id', '=', 'fs.institute_id').onRef('i.organization_id', '=', 'fs.organization_id'))
    .leftJoin('reservation_categories as rc', 'rc.id', 'fs.reservation_category_id')
    .selectAll('fs')
    .select([
      't.name as trade_name', 't.trade_type', 't.duration_months',
      'i.official_name as institute_name', 'i.mis_code as institute_mis_code',
      'rc.name as reservation_category_name',
    ])
    .where('fs.organization_id', '=', orgId)
    .where('fs.id', '=', structureId)
    .executeTakeFirstOrThrow();
  const items = await db
    .selectFrom('fee_structure_items as fsi')
    .innerJoin('fee_heads as fh', (j) => j.onRef('fh.id', '=', 'fsi.fee_head_id').onRef('fh.organization_id', '=', 'fsi.organization_id'))
    .select([
      'fsi.id', 'fsi.fee_head_id', 'fsi.course_year', 'fsi.amount',
      'fh.head_code', 'fh.head_name', 'fh.is_refundable',
    ])
    .where('fsi.organization_id', '=', orgId)
    .where('fsi.fee_structure_id', '=', structureId)
    .orderBy('fsi.course_year')
    .orderBy('fh.sort_order')
    .orderBy('fsi.id')
    .execute();
  return { ...structure, items };
}

async function authorizeStructureWrite(
  request: Parameters<typeof authorize>[0],
  orgId: number,
  structure: { institute_id: unknown },
  nestedInstId: number | null,
  permission: string,
): Promise<{ userId: number }> {
  const scopeInst = structure.institute_id === null ? null : Number(structure.institute_id);
  if (nestedInstId !== null && scopeInst !== null && nestedInstId !== scopeInst) {
    throw notFound('Fee structure');
  }
  if (nestedInstId !== null && scopeInst === null) {
    // Institute routes may activate/edit an organization template only when the caller manages it org-wide.
    const { user } = await authorize(request, orgId, null, permission);
    return { userId: user.id };
  }
  const inst = nestedInstId ?? scopeInst;
  const { user } = await authorize(request, orgId, inst, permission);
  return { userId: user.id };
}

export function registerFeeSetupRoutes(app: FastifyInstance): void {
  // ================= Fee heads =================
  app.get('/orgs/:orgId/fee-heads', async (request) => {
    const { orgId } = z.object({ orgId: id }).parse(request.params);
    const query = headQuery.parse(request.query);
    const preferred = query.institute_id ?? null;
    await authorizeFlexible(request, orgId, 'fees.view', preferred);
    let q = app.db
      .selectFrom('fee_heads')
      .select(['id', 'organization_id', 'head_code', 'head_name', 'is_refundable', 'sort_order', 'status', 'created_at'])
      .where('organization_id', '=', orgId)
      .orderBy('sort_order')
      .orderBy('head_code');
    if (query.status) q = q.where('status', '=', query.status);
    else if (!query.institute_id) q = q.where('status', '=', 'ACTIVE');
    return { feeHeads: await q.execute() };
  });

  app.post('/orgs/:orgId/fee-heads', async (request, reply) => {
    const { orgId } = z.object({ orgId: id }).parse(request.params);
    await authorize(request, orgId, null, 'fees.manage');
    const body = feeHeadBody.parse(request.body);
    const headId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(
        await tx
          .insertInto('fee_heads')
          .values({
            organization_id: orgId,
            head_code: body.head_code,
            head_name: body.head_name,
            is_refundable: Number(body.is_refundable ?? false),
            sort_order: body.sort_order ?? 0,
            status: 'ACTIVE',
          })
          .executeTakeFirstOrThrow(),
      );
      await audit(tx, request, { organizationId: orgId, action: 'FEE_HEAD_CREATED', entityType: 'fee_head', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ feeHeadId: headId });
  });

  app.patch('/orgs/:orgId/fee-heads/:headId', async (request) => {
    const { orgId, headId } = headParams.parse(request.params);
    await authorize(request, orgId, null, 'fees.manage');
    const body = defined(feeHeadUpdate.parse(request.body));
    if (Object.keys(body).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await tx
        .selectFrom('fee_heads')
        .selectAll()
        .where('organization_id', '=', orgId)
        .where('id', '=', headId)
        .forUpdate()
        .executeTakeFirst();
      if (!before) throw notFound('Fee head');
      const patch: Record<string, unknown> = { ...body };
      if (body.is_refundable !== undefined) patch.is_refundable = Number(body.is_refundable);
      await tx.updateTable('fee_heads').set(patch as never).where('id', '=', headId).where('organization_id', '=', orgId).execute();
      await audit(tx, request, { organizationId: orgId, action: 'FEE_HEAD_UPDATED', entityType: 'fee_head', entityId: headId, oldData: before, newData: body });
    });
    return { ok: true };
  });

  // ================= Organization fee structure templates =================
  app.get('/orgs/:orgId/fee-structures', async (request) => {
    const { orgId } = z.object({ orgId: id }).parse(request.params);
    const query = structureQuery.parse(request.query);
    await authorizeFlexible(request, orgId, 'fees.view', query.institute_id ?? null);
    const rows = await listStructures(app.db, orgId, query.institute_id === undefined ? null : query.institute_id, query, null);
    return { feeStructures: rows };
  });

  app.post('/orgs/:orgId/fee-structures', async (request, reply) => {
    const { orgId } = z.object({ orgId: id }).parse(request.params);
    const { user } = await authorize(request, orgId, null, 'fees.manage');
    const body = feeStructureBody.parse(request.body);
    const created = await inTransaction(app.db, (tx) => createStructure(tx, request, orgId, null, user.id, body));
    return reply.status(201).send(created);
  });

  app.get('/orgs/:orgId/fee-structures/:structureId', async (request) => {
    const { orgId, structureId } = structureParams.parse(request.params);
    const structure = await loadStructure(app.db, orgId, structureId);
    await authorizeFlexible(request, orgId, 'fees.view', structure.institute_id === null ? null : Number(structure.institute_id));
    return { feeStructure: await structureDetail(app.db, orgId, structureId) };
  });

  app.patch('/orgs/:orgId/fee-structures/:structureId', async (request) => {
    const { orgId, structureId } = structureParams.parse(request.params);
    const structure = await loadStructure(app.db, orgId, structureId);
    const { userId } = await authorizeStructureWrite(request, orgId, structure, null, 'fees.manage');
    const body = defined(feeStructureUpdate.parse(request.body));
    await updateStructure(app, request, orgId, structureId, null, userId, body);
    return { ok: true, feeStructure: await structureDetail(app.db, orgId, structureId) };
  });

  app.post('/orgs/:orgId/fee-structures/:structureId/activate', async (request) => {
    const { orgId, structureId } = structureParams.parse(request.params);
    const structure = await loadStructure(app.db, orgId, structureId);
    const { userId } = await authorizeStructureWrite(request, orgId, structure, null, 'fees.manage');
    await activateStructure(app, request, orgId, structureId, null, userId);
    return { ok: true, feeStructure: await structureDetail(app.db, orgId, structureId) };
  });

  app.post('/orgs/:orgId/fee-structures/:structureId/copy', async (request, reply) => {
    const { orgId, structureId } = structureParams.parse(request.params);
    const source = await loadStructure(app.db, orgId, structureId);
    const body = feeStructureCopyBody.parse(request.body ?? {});
    await authorizeStructureWrite(request, orgId, source, null, 'fees.manage');
    const targetInstId = body.institute_id === undefined ? null : body.institute_id;
    const { user } = await authorize(request, orgId, targetInstId, 'fees.manage');
    const created = await inTransaction(app.db, (tx) => copyStructure(tx, request, orgId, source.id, targetInstId, user.id, body));
    return reply.status(201).send(created);
  });

  // ================= Institute fee structures =================
  app.get('/orgs/:orgId/institutes/:instId/fee-structures', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    const query = structureQuery.parse(request.query);
    await authorize(request, orgId, instId, 'fees.view');
    return { feeStructures: await listStructures(app.db, orgId, instId, query, instId) };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-structures', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const body = feeStructureBody.parse(request.body);
    const created = await inTransaction(app.db, (tx) => createStructure(tx, request, orgId, instId, user.id, body));
    return reply.status(201).send(created);
  });

  app.get('/orgs/:orgId/institutes/:instId/fee-structures/:structureId', async (request) => {
    const { orgId, instId, structureId } = nestedStructureParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.view');
    const structure = await loadStructure(app.db, orgId, structureId);
    if (structure.institute_id !== null && Number(structure.institute_id) !== instId) throw notFound('Fee structure');
    return { feeStructure: await structureDetail(app.db, orgId, structureId) };
  });

  app.patch('/orgs/:orgId/institutes/:instId/fee-structures/:structureId', async (request) => {
    const { orgId, instId, structureId } = nestedStructureParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const structure = await loadStructure(app.db, orgId, structureId);
    if (structure.institute_id !== null && Number(structure.institute_id) !== instId) throw notFound('Fee structure');
    if (structure.institute_id === null) await authorize(request, orgId, null, 'fees.manage');
    const body = defined(feeStructureUpdate.parse(request.body));
    await updateStructure(app, request, orgId, structureId, instId, user.id, body);
    return { ok: true, feeStructure: await structureDetail(app.db, orgId, structureId) };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-structures/:structureId/activate', async (request) => {
    const { orgId, instId, structureId } = nestedStructureParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'fees.manage');
    const structure = await loadStructure(app.db, orgId, structureId);
    if (structure.institute_id !== null && Number(structure.institute_id) !== instId) throw notFound('Fee structure');
    if (structure.institute_id === null) await authorize(request, orgId, null, 'fees.manage');
    await activateStructure(app, request, orgId, structureId, instId, user.id);
    return { ok: true, feeStructure: await structureDetail(app.db, orgId, structureId) };
  });

  app.post('/orgs/:orgId/institutes/:instId/fee-structures/:structureId/copy', async (request, reply) => {
    const { orgId, instId, structureId } = nestedStructureParams.parse(request.params);
    await authorize(request, orgId, instId, 'fees.manage');
    const source = await loadStructure(app.db, orgId, structureId);
    if (source.institute_id !== null && Number(source.institute_id) !== instId) throw notFound('Fee structure');
    const body = feeStructureCopyBody.parse(request.body ?? {});
    const targetInstId = body.institute_id ?? instId;
    const { user } = await authorize(request, orgId, targetInstId, 'fees.manage');
    const created = await inTransaction(app.db, (tx) => copyStructure(tx, request, orgId, source.id, targetInstId, user.id, body));
    return reply.status(201).send(created);
  });
}

async function listStructures(
  db: Database,
  orgId: number,
  instituteFilter: number | null | undefined,
  query: z.infer<typeof structureQuery>,
  nestedInstId: number | null,
) {
  let q = db
    .selectFrom('fee_structures as fs')
    .innerJoin('cts_trades as t', 't.id', 'fs.cts_trade_id')
    .leftJoin('institutes as i', (j) => j.onRef('i.id', '=', 'fs.institute_id').onRef('i.organization_id', '=', 'fs.organization_id'))
    .leftJoin('reservation_categories as rc', 'rc.id', 'fs.reservation_category_id')
    .selectAll('fs')
    .select([
      't.name as trade_name', 't.trade_type', 't.duration_months',
      'i.official_name as institute_name', 'i.mis_code as institute_mis_code',
      'rc.name as reservation_category_name',
    ])
    .where('fs.organization_id', '=', orgId)
    .orderBy('fs.institute_id', 'desc')
    .orderBy('fs.cts_trade_id')
    .orderBy('fs.reservation_category_id')
    .orderBy('fs.version_no', 'desc');

  if (nestedInstId !== null) {
    // Institute users see their own cards and organization templates they can copy from.
    q = q.where((eb) => eb.or([eb('fs.institute_id', '=', nestedInstId), eb('fs.institute_id', 'is', null)]));
  } else if (instituteFilter === null) {
    q = q.where('fs.institute_id', 'is', null);
  } else if (instituteFilter !== undefined) {
    q = q.where((eb) => eb.or([eb('fs.institute_id', '=', instituteFilter), eb('fs.institute_id', 'is', null)]));
  }
  if (query.cts_trade_id) q = q.where('fs.cts_trade_id', '=', query.cts_trade_id);
  if (query.reservation_category_id) q = q.where('fs.reservation_category_id', '=', query.reservation_category_id);
  if (query.status) q = q.where('fs.status', '=', query.status);
  else if (query.include_inactive !== 'true') q = q.where('fs.status', '!=', 'INACTIVE');

  const structures = await q.execute();
  if (structures.length === 0) return [];
  const ids = structures.map((s) => Number(s.id));
  const items = await db
    .selectFrom('fee_structure_items as fsi')
    .innerJoin('fee_heads as fh', (j) => j.onRef('fh.id', '=', 'fsi.fee_head_id').onRef('fh.organization_id', '=', 'fsi.organization_id'))
    .select(['fsi.id', 'fsi.fee_structure_id', 'fsi.fee_head_id', 'fsi.course_year', 'fsi.amount', 'fh.head_code', 'fh.head_name', 'fh.is_refundable'])
    .where('fsi.organization_id', '=', orgId)
    .where('fsi.fee_structure_id', 'in', ids)
    .orderBy('fsi.course_year')
    .orderBy('fsi.id')
    .execute();
  return structures.map((s) => ({ ...s, items: items.filter((i) => Number(i.fee_structure_id) === Number(s.id)) }));
}

async function createStructure(
  tx: Tx,
  request: Parameters<typeof audit>[1],
  orgId: number,
  instId: number | null,
  userId: number,
  body: z.infer<typeof feeStructureBody>,
): Promise<{ feeStructureId: number; version_no: number; status: 'DRAFT' }> {
  const categoryId = body.reservation_category_id ?? null;
  const effectiveTo = body.effective_to ?? null;
  await validateStructureChildren(tx, {
    orgId,
    instId,
    tradeId: body.cts_trade_id,
    categoryId,
    effectiveFrom: body.effective_from,
    effectiveTo,
    items: body.items,
  });
  const version = body.version_no ?? (await nextVersion(tx, { orgId, instId, tradeId: body.cts_trade_id, categoryId }));
  const structureId = insertedId(
    await tx
      .insertInto('fee_structures')
      .values({
        organization_id: orgId,
        institute_id: instId,
        cts_trade_id: body.cts_trade_id,
        reservation_category_id: categoryId,
        structure_code: body.structure_code,
        structure_name: body.structure_name,
        version_no: version,
        effective_from: body.effective_from,
        effective_to: effectiveTo,
        status: 'DRAFT',
        created_by: userId,
      })
      .executeTakeFirstOrThrow(),
  );
  await insertStructureItems(tx, orgId, structureId, body.items);
  await audit(tx, request, {
    organizationId: orgId,
    instituteId: instId,
    action: 'FEE_STRUCTURE_CREATED',
    entityType: 'fee_structure',
    entityId: structureId,
    newData: { ...body, version_no: version, institute_id: instId },
  });
  return { feeStructureId: structureId, version_no: version, status: 'DRAFT' };
}

async function updateStructure(
  app: FastifyInstance,
  request: Parameters<typeof audit>[1],
  orgId: number,
  structureId: number,
  expectedInstId: number | null,
  userId: number,
  body: Partial<z.infer<typeof feeStructureBody>>,
): Promise<void> {
  if (Object.keys(body).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
  await inTransaction(app.db, async (tx) => {
    const before = await loadStructure(tx, orgId, structureId, true);
    if (expectedInstId !== null && before.institute_id !== null && Number(before.institute_id) !== expectedInstId) {
      throw notFound('Fee structure');
    }
    if (before.status !== 'DRAFT') {
      throw new AppError(422, 'STRUCTURE_NOT_DRAFT', 'Only draft fee structures can be edited; create a new version instead', { status: before.status });
    }
    const existingItems = body.items
      ? []
      : await tx
          .selectFrom('fee_structure_items')
          .select(['fee_head_id', 'course_year', 'amount'])
          .where('organization_id', '=', orgId)
          .where('fee_structure_id', '=', structureId)
          .execute();
    const items: ItemInput[] = body.items ?? existingItems.map((i) => ({
      fee_head_id: Number(i.fee_head_id),
      course_year: Number(i.course_year) as 1 | 2,
      amount: Number(i.amount),
    }));
    const next = {
      cts_trade_id: body.cts_trade_id ?? Number(before.cts_trade_id),
      reservation_category_id: body.reservation_category_id === undefined
        ? (before.reservation_category_id === null ? null : Number(before.reservation_category_id))
        : body.reservation_category_id,
      effective_from: body.effective_from ?? before.effective_from,
      effective_to: body.effective_to === undefined ? before.effective_to : body.effective_to,
    };
    await validateStructureChildren(tx, {
      orgId,
      instId: before.institute_id === null ? null : Number(before.institute_id),
      tradeId: next.cts_trade_id,
      categoryId: next.reservation_category_id,
      effectiveFrom: next.effective_from,
      effectiveTo: next.effective_to,
      items,
    });
    const patch: Record<string, unknown> = {
      ...next,
      ...(body.structure_code !== undefined ? { structure_code: body.structure_code } : {}),
      ...(body.structure_name !== undefined ? { structure_name: body.structure_name } : {}),
      ...(body.version_no !== undefined ? { version_no: body.version_no } : {}),
    };
    await tx.updateTable('fee_structures').set(patch as never).where('id', '=', structureId).where('organization_id', '=', orgId).execute();
    if (body.items) {
      await tx.deleteFrom('fee_structure_items').where('organization_id', '=', orgId).where('fee_structure_id', '=', structureId).execute();
      await insertStructureItems(tx, orgId, structureId, body.items);
    }
    await audit(tx, request, {
      organizationId: orgId,
      instituteId: before.institute_id === null ? null : Number(before.institute_id),
      action: 'FEE_STRUCTURE_UPDATED',
      entityType: 'fee_structure',
      entityId: structureId,
      oldData: before,
      newData: { ...body, updated_by: userId },
    });
  });
}

async function activateStructure(
  app: FastifyInstance,
  request: Parameters<typeof audit>[1],
  orgId: number,
  structureId: number,
  expectedInstId: number | null,
  userId: number,
): Promise<void> {
  await inTransaction(app.db, async (tx) => {
    const structure = await loadStructure(tx, orgId, structureId, true);
    if (expectedInstId !== null && structure.institute_id !== null && Number(structure.institute_id) !== expectedInstId) {
      throw notFound('Fee structure');
    }
    if (structure.status !== 'DRAFT') {
      throw new AppError(422, 'INVALID_STATUS', 'Only draft fee structures can be activated', { status: structure.status });
    }
    const items = await tx
      .selectFrom('fee_structure_items')
      .select(['fee_head_id', 'course_year', 'amount'])
      .where('organization_id', '=', orgId)
      .where('fee_structure_id', '=', structureId)
      .execute();
    if (items.length === 0) throw new AppError(422, 'STRUCTURE_EMPTY', 'Add at least one fee item before activation');
    await validateStructureChildren(tx, {
      orgId,
      instId: structure.institute_id === null ? null : Number(structure.institute_id),
      tradeId: Number(structure.cts_trade_id),
      categoryId: structure.reservation_category_id === null ? null : Number(structure.reservation_category_id),
      effectiveFrom: structure.effective_from,
      effectiveTo: structure.effective_to,
      items: items.map((i) => ({
        fee_head_id: Number(i.fee_head_id),
        course_year: Number(i.course_year) as 1 | 2,
        amount: Number(i.amount),
      })),
    });
    await tx
      .updateTable('fee_structures')
      .set({ status: 'ACTIVE', activated_by: userId, activated_at: sql<Date>`UTC_TIMESTAMP()` })
      .where('organization_id', '=', orgId)
      .where('id', '=', structureId)
      .execute();
    await audit(tx, request, {
      organizationId: orgId,
      instituteId: structure.institute_id === null ? null : Number(structure.institute_id),
      action: 'FEE_STRUCTURE_ACTIVATED',
      entityType: 'fee_structure',
      entityId: structureId,
      oldData: { status: structure.status },
      newData: { status: 'ACTIVE' },
    });
  });
}

async function copyStructure(
  tx: Tx,
  request: Parameters<typeof audit>[1],
  orgId: number,
  sourceId: number,
  targetInstId: number | null,
  userId: number,
  body: z.infer<typeof feeStructureCopyBody>,
): Promise<{ feeStructureId: number; version_no: number; status: 'DRAFT' }> {
  const source = await loadStructure(tx, orgId, sourceId);
  const sourceItems = await tx
    .selectFrom('fee_structure_items')
    .select(['fee_head_id', 'course_year', 'amount'])
    .where('organization_id', '=', orgId)
    .where('fee_structure_id', '=', sourceId)
    .orderBy('course_year')
    .orderBy('id')
    .execute();
  if (sourceItems.length === 0) throw new AppError(422, 'STRUCTURE_EMPTY', 'Source fee structure has no items');
  const categoryId = body.reservation_category_id === undefined
    ? (source.reservation_category_id === null ? null : Number(source.reservation_category_id))
    : body.reservation_category_id;
  const effectiveFrom = body.effective_from ?? source.effective_from;
  const effectiveTo = body.effective_to === undefined ? source.effective_to : body.effective_to;
  const items: ItemInput[] = sourceItems.map((i) => ({
    fee_head_id: Number(i.fee_head_id),
    course_year: Number(i.course_year) as 1 | 2,
    amount: Number(i.amount),
  }));
  await validateStructureChildren(tx, {
    orgId,
    instId: targetInstId,
    tradeId: Number(source.cts_trade_id),
    categoryId,
    effectiveFrom,
    effectiveTo,
    items,
  });
  const version = await nextVersion(tx, { orgId, instId: targetInstId, tradeId: Number(source.cts_trade_id), categoryId });
  const structureId = insertedId(
    await tx
      .insertInto('fee_structures')
      .values({
        organization_id: orgId,
        institute_id: targetInstId,
        cts_trade_id: source.cts_trade_id,
        reservation_category_id: categoryId,
        structure_code: (body.structure_code ?? source.structure_code).slice(0, 50),
        structure_name: (body.structure_name ?? source.structure_name).slice(0, 150),
        version_no: version,
        effective_from: effectiveFrom,
        effective_to: effectiveTo,
        copied_from_id: source.id,
        status: 'DRAFT',
        created_by: userId,
      })
      .executeTakeFirstOrThrow(),
  );
  await insertStructureItems(tx, orgId, structureId, items);
  await audit(tx, request, {
    organizationId: orgId,
    instituteId: targetInstId,
    action: 'FEE_STRUCTURE_COPIED',
    entityType: 'fee_structure',
    entityId: structureId,
    newData: { copied_from_id: source.id, target_institute_id: targetInstId, version_no: version },
  });
  return { feeStructureId: structureId, version_no: version, status: 'DRAFT' };
}
