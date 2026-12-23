import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import type { Config } from '../config.js';
import { indianDate } from '../dates.js';
import { inTransaction, insertedId, type Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { AFFILIATION_YEARS, complianceReminders, DST_LIMITS, INSTRUCTOR_TYPES, lastDayAfterYears } from '../services/compliance.js';
import { signedFileUrl, storeUpload, uploadBodyLimit } from '../services/files.js';
import { addMonths } from '../services/results.js';
import { defined, id, instParams, isoDate, mobile } from './params.js';

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).nullish().transform((v) => (v === undefined ? undefined : v || null));
const file = z.object({ original_name: z.string().trim().min(1).max(255), content_base64: z.string().min(1) });

const staffFields = {
  employee_code: text(40).min(1),
  full_name: text(150).min(2),
  father_name: optionalText(150),
  date_of_birth: isoDate.nullish(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHERS']).nullish(),
  mobile,
  email: z.email().max(191).nullish(),
  staff_type: z.enum(['PRINCIPAL', ...INSTRUCTOR_TYPES, 'OFFICE', 'OTHER']),
  designation: text(100).min(2),
  highest_qualification: optionalText(150),
  technical_qualification: optionalText(150),
  cits_certificate_no: optionalText(80),
  experience_years: z.number().min(0).max(60).nullish(),
  employment_type: z.enum(['REGULAR', 'CONTRACT', 'GUEST']),
  joining_date: isoDate,
};
export const staffMemberBody = z.object(staffFields);
export const staffMemberUpdate = z.object(staffFields).partial().strict();
export const nimsBody = z.object({
  status: z.enum(['NOT_REGISTERED', 'REGISTERED', 'SENT_BACK', 'APPROVED', 'REJECTED']),
  authorized_iti_mis_code: optionalText(30),
  iprn: optionalText(40),
  on: isoDate.optional(),
});
export const relieveBody = z.object({ relieving_date: isoDate });
export const assignmentBody = z.object({ trade_unit_id: id, subject_role: z.enum(['TRADE', 'WORKSHOP_CALC_SCIENCE', 'ENGINEERING_DRAWING', 'EMPLOYABILITY_SKILLS']), assigned_from: isoDate });
export const assignmentUpdate = z.object({ nims_mapped: z.boolean().optional(), assigned_to: isoDate.optional() }).strict();

const mouFields = {
  trade_unit_id: id,
  industry_name: text(200).min(2),
  industry_address: text(500).min(3),
  industry_state_id: id,
  industry_district_id: id.nullish(),
  industry_contact_name: optionalText(150),
  industry_contact_mobile: mobile.nullish(),
  industry_pan: z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Invalid PAN').nullish(),
  industry_gstin: z.string().regex(/^[0-9]{2}[A-Z0-9]{13}$/, 'Invalid GSTIN').nullish(),
  industry_registration_no: optionalText(100),
  industry_employees: z.number().int().min(0).max(10_000_000).nullish(),
  industry_avg_turnover: z.number().min(0).max(9_999_999_999_999).nullish(),
  mou_start_date: isoDate,
  mou_end_date: isoDate,
  conversion_type: z.enum(['CONVERSION_OF_EXISTING_UNIT', 'NEW_UNIT']),
};
export const mouBody = z.object(mouFields);
export const mouUpdate = z.object(mouFields).omit({ trade_unit_id: true }).partial().strict();
export const mouStatusBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('submit') }),
  z.object({ action: z.literal('approve'), dgt_order_reference: text(255).min(3) }),
  z.object({ action: z.literal('reject'), reason: text(255).min(2) }),
  z.object({ action: z.literal('terminate'), reason: text(255).min(2) }),
]);
export const mouFileBody = file;

const EVENT_TYPES = ['NEW_AFFILIATION', 'ADD_TRADE_UNIT', 'SHIFTING_LOCATION', 'NAME_CHANGE', 'MERGER', 'SCVT_TO_NCVET_CONVERSION', 'DST_CONVERSION', 'RENEWAL', 'DE_AFFILIATION', 'GRADING', 'INSPECTION', 'OTHER'] as const;
export const affiliationEventBody = z.object({
  event_type: z.enum(EVENT_TYPES),
  trade_unit_id: id.nullish(),
  merged_into_institute_id: id.nullish(),
  portal_application_no: optionalText(80),
  applied_on: isoDate.nullish(),
  /** NAME_CHANGE: the new official name. SHIFTING_LOCATION: the new address. Copied to the institute on approval. */
  new_name: text(200).min(3).nullish(),
  new_address: text(255).min(3).nullish(),
  remarks: optionalText(500),
});
export const affiliationEventStatusBody = z.object({
  status: z.enum(['APPLIED', 'UNDER_INSPECTION', 'APPROVED', 'REJECTED', 'WITHDRAWN']),
  portal_application_no: optionalText(80),
  applied_on: isoDate.nullish(),
  order_number: optionalText(255),
  order_date: isoDate.nullish(),
  effective_date: isoDate.nullish(),
  /** RENEWAL and NEW_AFFILIATION; empty = six years from the effective date. */
  valid_until: isoDate.nullish(),
  remarks: optionalText(500),
  file: file.nullish(),
});

const RECORD_TYPES = ['WATER_QUALITY_TEST', 'WATER_DISINFECTION_LOG', 'EVACUATION_DRILL', 'EVACUATION_TEAM_TRAINING', 'STRUCTURAL_AUDIT', 'STRUCTURAL_SAFETY_CERTIFICATE', 'FIRE_SAFETY_CERTIFICATE', 'LAND_LEASE_DEED', 'ELECTRICITY_BILL', 'STAFF_SALARY_PROOF', 'GEO_TAGGED_PHOTOS', 'OTHER'] as const;
export const complianceRecordBody = z.object({
  record_type: z.enum(RECORD_TYPES),
  title: text(200).min(2),
  record_date: isoDate,
  valid_until: isoDate.nullish(),
  next_due_date: isoDate.nullish(),
  issued_by: optionalText(200),
  remarks: optionalText(500),
  file: file.nullish(),
});
export const complianceRemoveBody = z.object({ reason: text(255).min(2) });
export const gradingBody = z.object({ academic_session_id: id, grading_score: z.number().min(0).max(10), source_reference: text(255).min(3) });

const staffParams = instParams.extend({ staffId: id });
const assignmentParams = instParams.extend({ assignmentId: id });
const mouParams = instParams.extend({ mouId: id });
const mouFileParams = mouParams.extend({ kind: z.enum(['mou', 'ojt-plan']) });
const eventParams = instParams.extend({ eventId: id });
const recordParams = instParams.extend({ recordId: id });

const at = (date: string) => new Date(`${date}T06:30:00Z`);

export function registerComplianceRoutes(app: FastifyInstance, config: Config): void {
  const limit = { bodyLimit: uploadBodyLimit(config) };

  /** Write the upload first (outside the transaction), then its row in the same transaction as the record. */
  const save = async (upload: z.infer<typeof file> | null | undefined, orgId: number) =>
    upload ? storeUpload(config, `${orgId}/compliance`, upload.original_name, upload.content_base64) : null;
  const addFile = async (tx: Tx, orgId: number, instId: number, userId: number, stored: Awaited<ReturnType<typeof save>>) =>
    stored ? insertedId(await tx.insertInto('files').values({ organization_id: orgId, institute_id: instId, ...stored, uploaded_by: userId }).executeTakeFirstOrThrow()) : null;

  app.get('/orgs/:orgId/institutes/:instId/compliance/overview', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.view');
    const institute = await app.db.selectFrom('institutes').select(['ownership', 'affiliation_granted_on', 'affiliation_valid_until']).where('id', '=', instId).where('organization_id', '=', orgId).executeTakeFirstOrThrow();
    const gradings = await app.db.selectFrom('institute_gradings as g').innerJoin('academic_sessions as s', 's.id', 'g.academic_session_id')
      .select(['g.academic_session_id', 's.label as session_label', 'g.grading_score', 'g.source_reference']).where('g.institute_id', '=', instId).orderBy('s.session_year', 'desc').orderBy('s.id', 'desc').execute();
    return { institute, gradings: gradings.map((g) => ({ ...g, grading_score: Number(g.grading_score) })), reminders: await complianceReminders(app.db, config, orgId, [instId]) };
  });

  app.put('/orgs/:orgId/institutes/:instId/compliance/gradings', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'compliance.manage');
    const body = gradingBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      if (!(await tx.selectFrom('academic_sessions').select('id').where('id', '=', body.academic_session_id).executeTakeFirst())) throw new AppError(422, 'UNKNOWN_SESSION', 'Academic session not found');
      const before = await tx.selectFrom('institute_gradings').selectAll().where('institute_id', '=', instId).where('academic_session_id', '=', body.academic_session_id).forUpdate().executeTakeFirst();
      const values = { grading_score: String(body.grading_score), source_reference: body.source_reference, recorded_by: user.id };
      if (before) await tx.updateTable('institute_gradings').set(values).where('institute_id', '=', instId).where('academic_session_id', '=', body.academic_session_id).execute();
      else await tx.insertInto('institute_gradings').values({ organization_id: orgId, institute_id: instId, academic_session_id: body.academic_session_id, ...values }).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'GRADING_RECORDED', entityType: 'institute_grading', entityId: body.academic_session_id, oldData: before, newData: body });
    });
    return { ok: true };
  });

  // ================= Instructors and NIMS =================
  app.get('/orgs/:orgId/institutes/:instId/compliance/staff', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.view');
    const staff = await app.db.selectFrom('staff_members')
      .select(['id', 'employee_code', 'full_name', 'father_name', 'date_of_birth', 'gender', 'mobile', 'email', 'staff_type', 'designation', 'highest_qualification', 'technical_qualification', 'cits_certificate_no', 'experience_years', 'nims_status', 'authorized_iti_mis_code', 'iprn', 'nims_registered_at', 'nims_approved_at', 'employment_type', 'joining_date', 'relieving_date', 'status'])
      .where('organization_id', '=', orgId).where('institute_id', '=', instId).orderBy('status').orderBy('full_name').execute();
    const assignments = await app.db.selectFrom('instructor_assignments as a')
      .innerJoin('trade_units as u', (j) => j.onRef('u.institute_id', '=', 'a.institute_id').onRef('u.id', '=', 'a.trade_unit_id'))
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .select(['a.id', 'a.staff_member_id', 'a.trade_unit_id', 't.name as trade_name', 'u.unit_no', 'u.sidh_shift_no', 'a.subject_role', 'a.assigned_from', 'a.assigned_to', 'a.nims_mapping_status'])
      .where('a.institute_id', '=', instId).orderBy('a.assigned_from').execute();
    return { staff: staff.map((s) => ({ ...s, experience_years: s.experience_years === null ? null : Number(s.experience_years), assignments: assignments.filter((a) => Number(a.staff_member_id) === Number(s.id)).map(({ staff_member_id: _, ...a }) => a) })) };
  });

  app.post('/orgs/:orgId/institutes/:instId/compliance/staff', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.manage');
    const body = staffMemberBody.parse(request.body);
    const staffId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(await tx.insertInto('staff_members').values({ ...body, organization_id: orgId, institute_id: instId }).executeTakeFirstOrThrow());
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'STAFF_MEMBER_CREATED', entityType: 'staff_member', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ staffId });
  });

  async function lockStaff(tx: Tx, orgId: number, instId: number, staffId: number) {
    const row = await tx.selectFrom('staff_members').selectAll().where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', staffId).forUpdate().executeTakeFirst();
    if (!row) throw notFound('Staff member');
    if (row.status !== 'ACTIVE') throw new AppError(422, 'STAFF_RELIEVED', 'This staff member has left the institute');
    return row;
  }

  app.patch('/orgs/:orgId/institutes/:instId/compliance/staff/:staffId', async (request) => {
    const { orgId, instId, staffId } = staffParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.manage');
    const { experience_years: years, ...rest } = staffMemberUpdate.parse(request.body);
    const changes = defined({ ...rest, experience_years: years === undefined ? undefined : years?.toFixed(1) ?? null });
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await lockStaff(tx, orgId, instId, staffId);
      await tx.updateTable('staff_members').set(changes).where('id', '=', staffId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'STAFF_MEMBER_UPDATED', entityType: 'staff_member', entityId: staffId, oldData: Object.fromEntries(Object.keys(changes).map((k) => [k, before[k as keyof typeof before]])), newData: changes });
    });
    return { ok: true };
  });

  const unmap = (tx: Tx, instId: number, staffId: number) =>
    tx.updateTable('instructor_assignments').set({ nims_mapping_status: 'UNMAPPED' }).where('institute_id', '=', instId).where('staff_member_id', '=', staffId).where('nims_mapping_status', '=', 'MAPPED').execute();

  /** The NIMS stage shown on SIDH. Approval needs the IPRN; without it the instructor's units are no longer mapped. */
  app.post('/orgs/:orgId/institutes/:instId/compliance/staff/:staffId/nims', async (request) => {
    const { orgId, instId, staffId } = staffParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.manage');
    const body = nimsBody.parse(request.body);
    const date = body.on ?? indianDate();
    if (date > indianDate()) throw new AppError(422, 'DATE_IN_FUTURE', 'This date cannot be in the future');
    await inTransaction(app.db, async (tx) => {
      const before = await lockStaff(tx, orgId, instId, staffId);
      if (!(INSTRUCTOR_TYPES as readonly string[]).includes(before.staff_type)) throw new AppError(422, 'STAFF_NOT_INSTRUCTOR', 'Only an instructor is registered on NIMS and mapped to units');
      const iprn = body.iprn === undefined ? before.iprn : body.iprn;
      if (body.status === 'APPROVED' && !iprn) throw new AppError(422, 'IPRN_REQUIRED', 'Enter the IPRN that NIMS issued on approval');
      const changes = {
        nims_status: body.status, iprn, authorized_iti_mis_code: body.authorized_iti_mis_code === undefined ? before.authorized_iti_mis_code : body.authorized_iti_mis_code,
        nims_registered_at: body.status === 'NOT_REGISTERED' ? null : body.status === 'REGISTERED' ? at(date) : before.nims_registered_at,
        nims_approved_at: body.status === 'APPROVED' ? at(date) : null,
      };
      await tx.updateTable('staff_members').set(changes).where('id', '=', staffId).execute();
      if (body.status !== 'APPROVED') await unmap(tx, instId, staffId);
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'NIMS_STATUS_CHANGED', entityType: 'staff_member', entityId: staffId, oldData: { nims_status: before.nims_status, iprn: before.iprn }, newData: { ...changes, on: date } });
    });
    return { ok: true };
  });

  app.post('/orgs/:orgId/institutes/:instId/compliance/staff/:staffId/relieve', async (request) => {
    const { orgId, instId, staffId } = staffParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.manage');
    const { relieving_date } = relieveBody.parse(request.body);
    if (relieving_date > indianDate()) throw new AppError(422, 'DATE_IN_FUTURE', 'This date cannot be in the future');
    await inTransaction(app.db, async (tx) => {
      const before = await lockStaff(tx, orgId, instId, staffId);
      if (relieving_date < before.joining_date) throw new AppError(422, 'DATES_REVERSED', 'The end date cannot be before the start date');
      await tx.updateTable('staff_members').set({ status: 'RELIEVED', relieving_date }).where('id', '=', staffId).execute();
      await tx.updateTable('instructor_assignments').set({ assigned_to: sql<string>`GREATEST(assigned_from, DATE(${relieving_date}))` }).where('institute_id', '=', instId).where('staff_member_id', '=', staffId).where((eb) => eb.or([eb('assigned_to', 'is', null), eb('assigned_to', '>', relieving_date)])).execute();
      await unmap(tx, instId, staffId);
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'STAFF_MEMBER_RELIEVED', entityType: 'staff_member', entityId: staffId, newData: { relieving_date } });
    });
    return { ok: true };
  });

  app.post('/orgs/:orgId/institutes/:instId/compliance/staff/:staffId/assignments', async (request, reply) => {
    const { orgId, instId, staffId } = staffParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'compliance.manage');
    const body = assignmentBody.parse(request.body);
    const assignmentId = await inTransaction(app.db, async (tx) => {
      const staff = await lockStaff(tx, orgId, instId, staffId);
      if (!(INSTRUCTOR_TYPES as readonly string[]).includes(staff.staff_type)) throw new AppError(422, 'STAFF_NOT_INSTRUCTOR', 'Only an instructor is registered on NIMS and mapped to units');
      if (body.assigned_from < staff.joining_date) throw new AppError(422, 'ASSIGNED_BEFORE_JOINING', 'The assignment cannot start before the joining date');
      const unit = await tx.selectFrom('trade_units').select('status').where('institute_id', '=', instId).where('id', '=', body.trade_unit_id).executeTakeFirst();
      if (!unit) throw new AppError(422, 'UNKNOWN_TRADE_UNIT', 'Trade unit not found in this institute');
      if (unit.status !== 'ACTIVE') throw new AppError(422, 'UNIT_NOT_ACTIVE', 'Trade unit must be active');
      const open = await tx.selectFrom('instructor_assignments').select('id').where('institute_id', '=', instId).where('staff_member_id', '=', staffId).where('trade_unit_id', '=', body.trade_unit_id).where('subject_role', '=', body.subject_role).where((eb) => eb.or([eb('assigned_to', 'is', null), eb('assigned_to', '>=', body.assigned_from)])).executeTakeFirst();
      if (open) throw new AppError(409, 'ALREADY_ASSIGNED', 'This instructor already has this unit and subject');
      const newId = insertedId(await tx.insertInto('instructor_assignments').values({ ...body, organization_id: orgId, institute_id: instId, staff_member_id: staffId, assigned_by: user.id }).executeTakeFirstOrThrow());
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'INSTRUCTOR_ASSIGNED', entityType: 'instructor_assignment', entityId: newId, newData: { staff_member_id: staffId, ...body } });
      return newId;
    });
    return reply.status(201).send({ assignmentId });
  });

  /** Record the NIMS mapping of the unit, or end the assignment. */
  app.patch('/orgs/:orgId/institutes/:instId/compliance/assignments/:assignmentId', async (request) => {
    const { orgId, instId, assignmentId } = assignmentParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.manage');
    const body = assignmentUpdate.parse(request.body);
    if (Object.keys(defined(body)).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const row = await tx.selectFrom('instructor_assignments').selectAll().where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', assignmentId).forUpdate().executeTakeFirst();
      if (!row) throw notFound('Assignment');
      const staff = await lockStaff(tx, orgId, instId, Number(row.staff_member_id));
      if (body.nims_mapped && (staff.nims_status !== 'APPROVED' || !staff.iprn)) throw new AppError(422, 'INSTRUCTOR_NOT_APPROVED', 'Only an instructor approved on NIMS with an IPRN can be mapped to a unit');
      if (body.assigned_to && body.assigned_to < row.assigned_from) throw new AppError(422, 'DATES_REVERSED', 'The end date cannot be before the start date');
      const changes = {
        ...(body.nims_mapped !== undefined ? { nims_mapping_status: body.nims_mapped ? 'MAPPED' as const : 'UNMAPPED' as const, nims_mapped_at: body.nims_mapped ? sql<Date>`UTC_TIMESTAMP()` : row.nims_mapped_at } : {}),
        ...(body.assigned_to ? { assigned_to: body.assigned_to } : {}),
      };
      await tx.updateTable('instructor_assignments').set(changes).where('id', '=', assignmentId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'INSTRUCTOR_ASSIGNMENT_UPDATED', entityType: 'instructor_assignment', entityId: assignmentId, oldData: { nims_mapping_status: row.nims_mapping_status, assigned_to: row.assigned_to }, newData: body });
    });
    return { ok: true };
  });

  // ================= DST MoUs =================
  app.get('/orgs/:orgId/institutes/:instId/compliance/dst-mous', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.view');
    const rows = await app.db.selectFrom('dst_mous as m')
      .innerJoin('trade_units as u', (j) => j.onRef('u.institute_id', '=', 'm.institute_id').onRef('u.id', '=', 'm.trade_unit_id'))
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .selectAll('m').select(['t.name as trade_name', 'u.unit_no', 'u.sidh_shift_no'])
      .where('m.organization_id', '=', orgId).where('m.institute_id', '=', instId).orderBy('m.id', 'desc').execute();
    return {
      mous: rows.map(({ ojt_plan_file_id, mou_file_id, created_by: _, organization_id: _o, institute_id: _i, ...m }) => ({
        ...m, industry_avg_turnover: m.industry_avg_turnover === null ? null : Number(m.industry_avg_turnover), has_mou_file: mou_file_id !== null, has_ojt_plan: ojt_plan_file_id !== null,
      })),
    };
  });

  async function checkPeriod(tx: Tx, tradeType: keyof typeof DST_LIMITS, start: string, end: string) {
    const { years } = DST_LIMITS[tradeType];
    if (end < await lastDayAfterYears(tx, start, years)) throw new AppError(422, 'DST_MOU_TOO_SHORT', 'The MoU must run at least 3 years for an engineering trade and 2 years for others', { years });
  }

  app.post('/orgs/:orgId/institutes/:instId/compliance/dst-mous', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'compliance.manage');
    const body = mouBody.parse(request.body);
    const mouId = await inTransaction(app.db, async (tx) => {
      const unit = await tx.selectFrom('trade_units as u').innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id').select(['u.status', 't.trade_type']).where('u.institute_id', '=', instId).where('u.id', '=', body.trade_unit_id).executeTakeFirst();
      if (!unit) throw new AppError(422, 'UNKNOWN_TRADE_UNIT', 'Trade unit not found in this institute');
      if (unit.status !== 'ACTIVE') throw new AppError(422, 'UNIT_NOT_ACTIVE', 'Trade unit must be active');
      await checkPeriod(tx, unit.trade_type, body.mou_start_date, body.mou_end_date);
      const newId = insertedId(await tx.insertInto('dst_mous').values({ ...body, industry_avg_turnover: body.industry_avg_turnover?.toFixed(2) ?? null, organization_id: orgId, institute_id: instId, trade_type: unit.trade_type, created_by: user.id }).executeTakeFirstOrThrow());
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'DST_MOU_CREATED', entityType: 'dst_mou', entityId: newId, newData: body });
      return newId;
    });
    return reply.status(201).send({ mouId });
  });

  async function lockMou(tx: Tx, orgId: number, instId: number, mouId: number, allowed: string[]) {
    const row = await tx.selectFrom('dst_mous').selectAll().where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', mouId).forUpdate().executeTakeFirst();
    if (!row) throw notFound('MoU');
    if (!allowed.includes(row.status)) throw new AppError(422, 'INVALID_STATUS', 'This is not possible in the present status', { status: row.status });
    return row;
  }

  app.patch('/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId', async (request) => {
    const { orgId, instId, mouId } = mouParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.manage');
    const { industry_avg_turnover: turnover, ...rest } = mouUpdate.parse(request.body);
    const changes = defined({ ...rest, industry_avg_turnover: turnover === undefined ? undefined : turnover?.toFixed(2) ?? null });
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await lockMou(tx, orgId, instId, mouId, ['DRAFT', 'REJECTED']);
      await checkPeriod(tx, before.trade_type, rest.mou_start_date ?? before.mou_start_date, rest.mou_end_date ?? before.mou_end_date);
      await tx.updateTable('dst_mous').set({ ...changes, status: 'DRAFT' }).where('id', '=', mouId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'DST_MOU_UPDATED', entityType: 'dst_mou', entityId: mouId, oldData: before, newData: changes });
    });
    return { ok: true };
  });

  app.put('/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId/files/:kind', limit, async (request) => {
    const { orgId, instId, mouId, kind } = mouFileParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'compliance.manage');
    const stored = await save(mouFileBody.parse(request.body), orgId);
    await inTransaction(app.db, async (tx) => {
      await lockMou(tx, orgId, instId, mouId, ['DRAFT', 'REJECTED']);
      const fileId = await addFile(tx, orgId, instId, user.id, stored);
      await tx.updateTable('dst_mous').set(kind === 'mou' ? { mou_file_id: fileId } : { ojt_plan_file_id: fileId }).where('id', '=', mouId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'DST_MOU_FILE_ADDED', entityType: 'dst_mou', entityId: mouId, newData: { kind, file_id: fileId } });
    });
    return { ok: true };
  });

  app.get('/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId/files/:kind', async (request) => {
    const { orgId, instId, mouId, kind } = mouFileParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.view');
    const row = await app.db.selectFrom('dst_mous').select(['mou_file_id', 'ojt_plan_file_id']).where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', mouId).executeTakeFirst();
    const fileId = kind === 'mou' ? row?.mou_file_id : row?.ojt_plan_file_id;
    if (!fileId) throw notFound('File');
    return signedFileUrl(Number(fileId), config);
  });

  /** Submit to DGT, then record its order. Approval turns the unit into a DST unit. */
  app.post('/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId/status', async (request) => {
    const { orgId, instId, mouId } = mouParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.manage');
    const body = mouStatusBody.parse(request.body);
    const allowed = { submit: ['DRAFT'], approve: ['SUBMITTED'], reject: ['SUBMITTED'], terminate: ['APPROVED'] }[body.action];
    const status = ({ submit: 'SUBMITTED', approve: 'APPROVED', reject: 'REJECTED', terminate: 'TERMINATED' } as const)[body.action];
    await inTransaction(app.db, async (tx) => {
      const mou = await lockMou(tx, orgId, instId, mouId, allowed);
      if (body.action === 'submit') {
        const need = DST_LIMITS[mou.trade_type];
        if ((mou.industry_employees ?? 0) < need.employees || Number(mou.industry_avg_turnover ?? 0) < need.turnover) {
          throw new AppError(422, 'DST_INDUSTRY_TOO_SMALL', 'The industry needs at least 40 employees and ₹1 crore turnover for an engineering trade, 6 employees and ₹10 lakh for others', { employees: need.employees, turnover: need.turnover });
        }
        if (!mou.mou_file_id || !mou.ojt_plan_file_id) throw new AppError(422, 'DST_FILES_MISSING', 'Upload the signed MoU and the OJT plan signed by the Principal, the instructor and the company first');
      }
      await tx.updateTable('dst_mous').set({ status, ...(body.action === 'approve' ? { dgt_order_reference: body.dgt_order_reference } : {}) }).where('id', '=', mouId).execute();
      if (body.action === 'approve') await tx.updateTable('trade_units').set({ training_mode: 'DST' }).where('institute_id', '=', instId).where('id', '=', mou.trade_unit_id).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: `DST_MOU_${status}`, entityType: 'dst_mou', entityId: mouId, oldData: { status: mou.status }, newData: { ...body, status } });
    });
    return { ok: true, status };
  });

  // ================= Affiliation events =================
  app.get('/orgs/:orgId/institutes/:instId/compliance/affiliation-events', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.view');
    const rows = await app.db.selectFrom('institute_affiliation_events as e')
      .leftJoin('trade_units as u', (j) => j.onRef('u.institute_id', '=', 'e.institute_id').onRef('u.id', '=', 'e.trade_unit_id'))
      .leftJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .select(['e.id', 'e.event_type', 'e.trade_unit_id', 't.name as trade_name', 'u.unit_no', 'u.sidh_shift_no', 'e.merged_into_institute_id', 'e.portal_application_no', 'e.applied_on', 'e.order_number', 'e.order_date', 'e.effective_date', 'e.new_value', 'e.status', 'e.remarks', 'e.order_file_id'])
      .where('e.organization_id', '=', orgId).where('e.institute_id', '=', instId).orderBy('e.id', 'desc').execute();
    return { events: rows.map(({ order_file_id, new_value, ...e }) => ({ ...e, new_value: new_value === null ? null : typeof new_value === 'string' ? JSON.parse(new_value) : new_value, has_file: order_file_id !== null })) };
  });

  app.post('/orgs/:orgId/institutes/:instId/compliance/affiliation-events', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'compliance.manage');
    const { new_name, new_address, ...body } = affiliationEventBody.parse(request.body);
    const needsUnit = ['DE_AFFILIATION', 'DST_CONVERSION'].includes(body.event_type);
    if (needsUnit && !body.trade_unit_id) throw new AppError(422, 'EVENT_UNIT_REQUIRED', 'Choose the trade unit this is about');
    if ((body.event_type === 'MERGER') !== Boolean(body.merged_into_institute_id) || body.merged_into_institute_id === instId) throw new AppError(422, 'EVENT_MERGER_INSTITUTE', 'A merger needs the other institute of the organization it merges into');
    const newValue = body.event_type === 'NAME_CHANGE' ? new_name && { official_name: new_name } : body.event_type === 'SHIFTING_LOCATION' ? new_address && { address_line: new_address } : null;
    if (['NAME_CHANGE', 'SHIFTING_LOCATION'].includes(body.event_type) && !newValue) throw new AppError(422, 'EVENT_NEW_VALUE_REQUIRED', 'Enter the new name or the new address');
    const eventId = await inTransaction(app.db, async (tx) => {
      if (body.trade_unit_id && !(await tx.selectFrom('trade_units').select('id').where('institute_id', '=', instId).where('id', '=', body.trade_unit_id).executeTakeFirst())) throw new AppError(422, 'UNKNOWN_TRADE_UNIT', 'Trade unit not found in this institute');
      if (body.merged_into_institute_id && !(await tx.selectFrom('institutes').select('id').where('organization_id', '=', orgId).where('id', '=', body.merged_into_institute_id).executeTakeFirst())) throw new AppError(422, 'EVENT_MERGER_INSTITUTE', 'A merger needs the other institute of the organization it merges into');
      const newId = insertedId(await tx.insertInto('institute_affiliation_events').values({ ...body, organization_id: orgId, institute_id: instId, new_value: newValue ? JSON.stringify(newValue) : null, status: body.applied_on ? 'APPLIED' : 'DRAFT', created_by: user.id }).executeTakeFirstOrThrow());
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'AFFILIATION_EVENT_CREATED', entityType: 'affiliation_event', entityId: newId, newData: { ...body, new_value: newValue } });
      return newId;
    });
    return reply.status(201).send({ eventId });
  });

  /**
   * Move an application forward. An approval needs the order, and then changes what it is about: the
   * validity (renewal), the name or address, the status of a unit (de-affiliation) or its mode (DST).
   */
  app.post('/orgs/:orgId/institutes/:instId/compliance/affiliation-events/:eventId/status', limit, async (request) => {
    const { orgId, instId, eventId } = eventParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'compliance.manage');
    const body = affiliationEventStatusBody.parse(request.body);
    const today = indianDate();
    const effective = body.effective_date ?? body.order_date ?? null;
    if (body.status === 'APPROVED') {
      if (!body.order_number || !body.order_date) throw new AppError(422, 'ORDER_REQUIRED', 'Enter the number and date of the order');
      if (body.order_date > today || effective! > today) throw new AppError(422, 'DATE_IN_FUTURE', 'This date cannot be in the future');
    }
    const stored = await save(body.file, orgId);
    await inTransaction(app.db, async (tx) => {
      const event = await tx.selectFrom('institute_affiliation_events').selectAll().where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', eventId).forUpdate().executeTakeFirst();
      if (!event) throw notFound('Affiliation event');
      if (['APPROVED', 'REJECTED', 'WITHDRAWN'].includes(event.status)) throw new AppError(422, 'INVALID_STATUS', 'This is not possible in the present status', { status: event.status });
      const institute = await tx.selectFrom('institutes').select(['official_name', 'address_line', 'affiliation_granted_on', 'affiliation_valid_until']).where('id', '=', instId).forUpdate().executeTakeFirstOrThrow();
      let oldValue: object | null = null;
      if (body.status === 'APPROVED') {
        const type = event.event_type;
        // An order about one unit does not change the validity of the whole ITI.
        if ((type === 'RENEWAL' || type === 'NEW_AFFILIATION') && event.trade_unit_id === null) {
          const validUntil = body.valid_until ?? await lastDayAfterYears(tx, effective!, AFFILIATION_YEARS);
          if (validUntil <= effective!) throw new AppError(422, 'DATES_REVERSED', 'The end date cannot be before the start date');
          oldValue = { affiliation_granted_on: institute.affiliation_granted_on, affiliation_valid_until: institute.affiliation_valid_until };
          await tx.updateTable('institutes').set({ affiliation_granted_on: effective, affiliation_valid_until: validUntil }).where('id', '=', instId).execute();
        } else if (type === 'NAME_CHANGE' || type === 'SHIFTING_LOCATION') {
          const next = (typeof event.new_value === 'string' ? JSON.parse(event.new_value) : event.new_value) as { official_name?: string; address_line?: string };
          oldValue = type === 'NAME_CHANGE' ? { official_name: institute.official_name } : { address_line: institute.address_line };
          await tx.updateTable('institutes').set(next).where('id', '=', instId).execute();
        } else if (type === 'DE_AFFILIATION' || type === 'DST_CONVERSION') {
          const unit = await tx.selectFrom('trade_units').select(['status', 'training_mode']).where('institute_id', '=', instId).where('id', '=', event.trade_unit_id!).forUpdate().executeTakeFirstOrThrow();
          oldValue = { status: unit.status, training_mode: unit.training_mode };
          if (type === 'DST_CONVERSION') await tx.updateTable('trade_units').set({ training_mode: 'DST' }).where('id', '=', event.trade_unit_id!).execute();
          else if (unit.status !== 'DE_AFFILIATED') {
            await tx.updateTable('trade_units').set({ status: 'DE_AFFILIATED', affiliated_to: sql<string>`GREATEST(COALESCE(affiliated_from, DATE(${effective})), DATE(${effective}))` }).where('id', '=', event.trade_unit_id!).execute();
            await tx.insertInto('trade_unit_affiliation_history').values({ organization_id: orgId, institute_id: instId, trade_unit_id: event.trade_unit_id!, previous_status: unit.status, new_status: 'DE_AFFILIATED', affiliation_order_ref: body.order_number!, effective_date: effective!, changed_by: user.id }).execute();
          }
        }
      }
      const changes = defined({
        status: body.status, portal_application_no: body.portal_application_no, applied_on: body.applied_on ?? (body.status === 'APPLIED' ? event.applied_on ?? today : undefined),
        order_number: body.order_number, order_date: body.order_date, effective_date: effective ?? undefined, remarks: body.remarks,
        old_value: oldValue ? JSON.stringify(oldValue) : undefined, order_file_id: await addFile(tx, orgId, instId, user.id, stored) ?? undefined,
      });
      await tx.updateTable('institute_affiliation_events').set(changes).where('id', '=', eventId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: `AFFILIATION_EVENT_${body.status}`, entityType: 'affiliation_event', entityId: eventId, oldData: { status: event.status, ...oldValue }, newData: { ...body, file: undefined, event_type: event.event_type } });
    });
    return { ok: true, status: body.status };
  });

  app.get('/orgs/:orgId/institutes/:instId/compliance/affiliation-events/:eventId/file', async (request) => {
    const { orgId, instId, eventId } = eventParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.view');
    const row = await app.db.selectFrom('institute_affiliation_events').select('order_file_id').where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', eventId).executeTakeFirst();
    if (!row?.order_file_id) throw notFound('File');
    return signedFileUrl(Number(row.order_file_id), config);
  });

  // ================= Records for the inspection =================
  app.get('/orgs/:orgId/institutes/:instId/compliance/records', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.view');
    const rows = await app.db.selectFrom('institute_compliance_records').select(['id', 'record_type', 'title', 'record_date', 'valid_until', 'next_due_date', 'issued_by', 'remarks', 'file_id'])
      .where('organization_id', '=', orgId).where('institute_id', '=', instId).orderBy('record_date', 'desc').orderBy('id', 'desc').execute();
    return { records: rows.map(({ file_id, ...r }) => ({ ...r, has_file: file_id !== null })) };
  });

  app.post('/orgs/:orgId/institutes/:instId/compliance/records', limit, async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'compliance.manage');
    const { file: upload, ...body } = complianceRecordBody.parse(request.body);
    if (body.record_date > indianDate()) throw new AppError(422, 'DATE_IN_FUTURE', 'This date cannot be in the future');
    if ([body.valid_until, body.next_due_date].some((d) => d && d < body.record_date)) throw new AppError(422, 'DATES_REVERSED', 'The end date cannot be before the start date');
    // Water is tested every three months (Affiliation Norms 2025, chapter 10).
    const nextDue = body.next_due_date ?? (body.record_type === 'WATER_QUALITY_TEST' ? addMonths(body.record_date, 3) : null);
    const stored = await save(upload, orgId);
    const recordId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(await tx.insertInto('institute_compliance_records').values({ ...body, next_due_date: nextDue, organization_id: orgId, institute_id: instId, file_id: await addFile(tx, orgId, instId, user.id, stored), created_by: user.id }).executeTakeFirstOrThrow());
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'COMPLIANCE_RECORD_ADDED', entityType: 'compliance_record', entityId: newId, newData: { ...body, next_due_date: nextDue } });
      return newId;
    });
    return reply.status(201).send({ recordId, next_due_date: nextDue });
  });

  app.get('/orgs/:orgId/institutes/:instId/compliance/records/:recordId/file', async (request) => {
    const { orgId, instId, recordId } = recordParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.view');
    const row = await app.db.selectFrom('institute_compliance_records').select('file_id').where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', recordId).executeTakeFirst();
    if (!row?.file_id) throw notFound('File');
    return signedFileUrl(Number(row.file_id), config);
  });

  /** A record entered by mistake. The whole row and the reason stay in the audit log. */
  app.post('/orgs/:orgId/institutes/:instId/compliance/records/:recordId/remove', async (request) => {
    const { orgId, instId, recordId } = recordParams.parse(request.params);
    await authorize(request, orgId, instId, 'compliance.manage');
    const { reason } = complianceRemoveBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const row = await tx.selectFrom('institute_compliance_records').selectAll().where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', recordId).forUpdate().executeTakeFirst();
      if (!row) throw notFound('Record');
      await tx.deleteFrom('institute_compliance_records').where('id', '=', recordId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'COMPLIANCE_RECORD_REMOVED', entityType: 'compliance_record', entityId: recordId, oldData: row, newData: { reason } });
    });
    return { ok: true };
  });
}
