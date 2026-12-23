import type { FastifyInstance } from 'fastify';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize, loadAccess, requireUser } from '../auth/context.js';
import type { Config } from '../config.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { indianDate } from '../dates.js';
import type { Admissions, Enrollments } from '../db/types.js';
import { AppError, forbidden, notFound } from '../errors.js';
import { assertNotCertified, assertTransfer, comesByTransfer } from '../services/admission-rules.js';
import { assertDstMou, assertPrivateCandidate } from '../services/compliance.js';
import { openFeeAccount } from '../services/fees.js';
import { signedFileUrl, storeUpload, uploadBodyLimit } from '../services/files.js';
import { addMonths, batchTrade, trainingEnd } from '../services/results.js';
import { docPrefix, nextDocumentNumber } from '../services/sequences.js';
import { isoDateTime, toDateTime } from './fees-shared.js';
import { defined, id, instParams, isoDate, mobile, pin } from './params.js';

// —— Students ——
const studentFields = {
  home_institute_id: id,
  student_code: z.string().trim().min(2).max(40).optional(),
  full_name: z.string().trim().min(2).max(99),
  full_name_hi: z.string().trim().max(150).nullish(),
  father_name: z.string().trim().min(2).max(99),
  mother_name: z.string().trim().min(2).max(99),
  guardian_name: z.string().trim().max(150).nullish(),
  guardian_relation: z.string().trim().max(40).nullish(),
  date_of_birth: isoDate,
  gender: z.enum(['MALE', 'FEMALE', 'OTHERS']),
  reservation_category_id: id,
  is_ews: z.boolean().optional(),
  is_pwd: z.boolean().optional(),
  pwd_category: z.enum(['BLIND', 'DEAF', 'MOTOR_DISABILITY', 'MENTAL_DISABILITY']).nullish(),
  sidh_highest_qualification: z.enum(['8TH', '10TH', '12TH', 'DIPLOMA', 'GRADUATE_AND_ABOVE']),
  tenth_subjects: z.enum(['SCIENCE_MATHS', 'VOCATIONAL', 'OTHER']).nullish(),
  aadhaar_last4: z.string().regex(/^[0-9]{4}$/, 'Last 4 digits').nullish(),
  aadhaar_vault_ref: z.string().trim().min(4).max(64).nullish(),
  apaar_id: z.string().trim().max(20).nullish(),
  apaar_consent_at: isoDateTime.nullish(),
  mobile,
  email: z.email().max(191).nullish(),
  address_line: z.string().trim().min(2).max(255),
  village_city: z.string().trim().min(2).max(150),
  district_id: id,
  state_id: id,
  pin_code: pin,
  domicile_state_id: id.nullish(),
};
export const studentBody = z.object(studentFields);
export const studentUpdate = z.object(studentFields).omit({ home_institute_id: true, student_code: true }).partial().strict();
const studentQuery = z.object({
  q: z.string().trim().max(100).optional(),
  institute_id: id.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
const studentParams = z.object({ orgId: id, studentId: id });

function studentView<T extends Record<string, unknown>>(row: T): Omit<T, 'aadhaar_vault_ref'> {
  const { aadhaar_vault_ref: _vault, ...rest } = row;
  return rest;
}

/** Visibility for student lists: org-wide users see all; institute-scoped users see their institutes. */
async function studentListInstituteScope(db: Database, userId: number, orgId: number): Promise<number[] | null> {
  const access = await loadAccess(db, userId, orgId, null);
  if (access.orgWide) {
    if (!access.permissions.has('admission.view')) throw forbidden();
    return null;
  }
  const visible: number[] = [];
  for (const instId of access.instituteIds ?? []) {
    const instAccess = await loadAccess(db, userId, orgId, instId);
    if (instAccess.permissions.has('admission.view')) visible.push(instId);
  }
  if (visible.length === 0) throw forbidden();
  return visible;
}

async function assertCategoryAndQuota(
  db: Database | Tx,
  stateId: number,
  categoryId: number,
  quotaId: number | null,
  admissionYear: number,
): Promise<void> {
  const category = await db.selectFrom('reservation_categories').select(['id', 'state_id']).where('id', '=', categoryId).executeTakeFirst();
  if (!category || (category.state_id !== null && Number(category.state_id) !== stateId)) {
    throw new AppError(422, 'INVALID_CATEGORY', 'Reservation category does not belong to the institute state');
  }
  if (quotaId !== null) {
    const quota = await db.selectFrom('horizontal_quotas').select(['id', 'state_id']).where('id', '=', quotaId).executeTakeFirst();
    if (!quota || (quota.state_id !== null && Number(quota.state_id) !== stateId)) {
      throw new AppError(422, 'INVALID_QUOTA', 'Horizontal quota does not belong to the institute state');
    }
  }
  const rules = await db
    .selectFrom('state_reservation_rules')
    .select('reservation_category_id')
    .where('state_id', '=', stateId)
    .where('admission_year', '=', admissionYear)
    .execute();
  const categories = rules.filter((r) => r.reservation_category_id !== null);
  if (categories.length === 0) return; // the prospectus of this year is not entered yet
  // The percentage of a quota is often not published, so a quota only has to be one of the state (checked above).
  const matches = categories.some((r) => Number(r.reservation_category_id) === categoryId);
  if (!matches) {
    throw new AppError(422, 'RESERVATION_RULE_MISMATCH', 'The seat category is not in the state reservation rules for this admission year');
  }
}

// —— Documents ——
export const documentBody = z.object({
  doc_type: z.enum(['PHOTO', 'SIGNATURE', 'AADHAAR', 'CASTE', 'INCOME', 'RESIDENCE', 'EWS', 'PWD', 'MARKSHEET', 'TC', 'MIGRATION', 'OTHER']),
  document_number: z.string().trim().max(100).nullish(),
  issued_by: z.string().trim().max(150).nullish(),
  issue_date: isoDate.nullish(),
  remarks: z.string().trim().max(255).nullish(),
  original_name: z.string().trim().min(1).max(255),
  mime_type: z.string().trim().min(3).max(100),
  content_base64: z.string().min(1),
});
export const documentUpdate = z.object({
  status: z.enum(['UPLOADED', 'VERIFIED', 'REJECTED']),
  remarks: z.string().trim().max(255).nullish(),
});
const documentParams = z.object({ orgId: id, studentId: id, docId: id });

// —— Batches ——
export const batchBody = z.object({
  trade_unit_id: id,
  academic_intake_id: id,
  batch_code: z.string().trim().min(2).max(50).optional(),
  seat_capacity: z.number().int().min(1).max(60).optional(),
});

// —— Admissions ——
const admissionFields = {
  batch_id: id,
  trainee_type: z.enum(['REGULAR', 'PRIVATE']).optional(),
  application_date: isoDate.optional(),
  admission_mode: z.enum(['MERIT', 'ITICAT', 'COUNSELLING', 'DIRECTORATE_ENROLLMENT', 'DIRECT', 'MANAGEMENT']),
  iticat_roll_number: z.string().trim().max(40).nullish(),
  merit_rank: z.number().int().min(1).max(10_000_000).nullish(),
  seat_category_id: id,
  horizontal_quota_id: id.nullish(),
  seat_pool: z.enum(['DISTRICT', 'OPEN', 'DIRECT', 'MANAGEMENT', 'NOT_APPLICABLE', 'STATE', 'OTHER_STATE']).optional(),
  counselling_round: z.enum(['ONLINE', 'MOP_UP', 'SPOT', 'NOT_APPLICABLE', 'ROUND_1', 'ROUND_2', 'ROUND_3', 'ROUND_4', 'ROUND_5', 'ROUND_6']).optional(),
  allotment_reference: z.string().trim().max(80).nullish(),
  seat_district_id: id.nullish(),
  medical_fit_on: isoDate.nullish(),
  medical_certificate_file_id: id.nullish(),
  state_reg_number: z.string().trim().regex(/^[A-Za-z0-9]+$/, 'Alphanumeric only').max(40).nullish(),
};
export const admissionBody = z.object({
  student_id: id,
  ...admissionFields,
  application_number: z.string().trim().min(2).max(60).optional(),
});
export const admissionUpdate = z.object(admissionFields).partial().strict();
export const approveBody = z.object({
  admission_date: isoDate.optional(),
  remarks: z.string().trim().max(500).optional(),
  medical_fit_on: isoDate.nullish(),
  medical_certificate_file_id: id.nullish(),
  /** Why the admission is approved before every needed document is verified, e.g. originals seen, scan to follow. */
  missing_documents_reason: z.string().trim().min(5).max(200).optional(),
});
export const rejectBody = z.object({ reason: z.string().trim().min(2).max(500) });
export const returnBody = z.object({ remarks: z.string().trim().min(2).max(500) });
const admissionParams = z.object({ orgId: id, instId: id, admissionId: id });

// —— Enrollments ——
export const enrollBody = z.object({
  admission_id: id,
  current_course_year: z.union([z.literal(1), z.literal(2)]).optional(),
});
export const verificationBody = z.object({
  method: z.enum(['AADHAAR', 'APAAR', 'NON_AADHAAR']),
  consent_collected_at: isoDateTime.nullish(),
  consent_file_id: id.nullish(),
  nodal_iti_mis_code: z.string().trim().max(30).nullish(),
  non_aadhaar_reason: z.string().trim().max(255).nullish(),
  status: z.enum(['PENDING', 'VERIFIED', 'FAILED', 'CANCELLED']).optional(),
  prn_issued: z.string().trim().max(30).nullish(),
  failure_reason: z.string().trim().max(255).nullish(),
});
export const withdrawBody = z.object({
  reason: z.string().trim().min(2).max(255),
  release_seat: z.boolean().optional(),
});
export const completeBody = z.object({ enrollment_ids: z.array(id).min(1).max(500) });
export const transferBody = z.object({
  to_admission_id: id,
  /** Order by which DGT allows a transfer after the last date. */
  exception_order_reference: z.string().trim().min(3).max(255).nullish(),
});
const enrollmentParams = z.object({ orgId: id, instId: id, enrollmentId: id });

interface BatchContext {
  batchId: number;
  instituteId: number;
  tradeUnitId: number;
  tradeId: number;
  tradeName: string;
  tradeType: 'ENGINEERING' | 'NON_ENGINEERING';
  durationMonths: number;
  minQualification: '8TH' | '10TH' | '12TH';
  minAgeYears: number;
  tenthSubjectRule: 'ANY' | 'SCIENCE_MATHS' | 'SCIENCE_MATHS_OR_VOCATIONAL';
  intakeId: number;
  sessionId: number;
  sessionYear: number;
  admissionStartDate: string | null;
  admissionEndDate: string;
  ageCutoffDate: string | null;
  prnCutoffDate: string | null;
  batchCapacity: number;
  instituteStateId: number;
  instituteOwnership: 'GOVT' | 'PRIVATE';
  stateCode: string;
  trainingMode: 'REGULAR' | 'DST';
  unitStatus: 'ACTIVE' | 'SUSPENDED' | 'DE_AFFILIATED';
  /** From state_admission_policies; null: no rule of this State is known. */
  domicileRule: 'NOT_SET' | 'NOT_REQUIRED' | 'CERTIFICATE' | 'COUNSELLING_SEATS' | null;
  medicalRule: 'NOT_SET' | 'NOT_REQUIRED' | 'GOVT_ITI' | 'ALL_ITI' | null;
  dstMinAgeYears: number | null;
  misCode: string;
}

async function getBatchContext(db: Database | Tx, orgId: number, instId: number, batchId: number, lock = false): Promise<BatchContext> {
  let q = db
    .selectFrom('batches as b')
    .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
    .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
    .innerJoin('academic_intakes as i', 'i.id', 'b.academic_intake_id')
    .innerJoin('academic_sessions as s', 's.id', 'i.academic_session_id')
    .innerJoin('institutes as inst', (j) => j.onRef('inst.id', '=', 'b.institute_id').onRef('inst.organization_id', '=', 'b.organization_id'))
    .innerJoin('states as st', 'st.id', 'inst.state_id')
    .leftJoin('state_admission_policies as pol', 'pol.state_id', 'inst.state_id')
    .select([
      'b.id as batchId', 'b.institute_id as instituteId', 'b.trade_unit_id as tradeUnitId', 'b.seat_capacity as batchCapacity',
      't.id as tradeId', 't.name as tradeName', 't.trade_type as tradeType', 't.duration_months as durationMonths',
      't.min_qualification as minQualification', 't.min_age_years as minAgeYears', 't.tenth_subject_rule as tenthSubjectRule',
      'i.id as intakeId', 'i.academic_session_id as sessionId', 'i.admission_start_date as admissionStartDate',
      'i.admission_end_date as admissionEndDate', 'i.age_cutoff_date as ageCutoffDate', 'i.prn_cutoff_date as prnCutoffDate',
      's.session_year as sessionYear', 'inst.state_id as instituteStateId', 'inst.ownership as instituteOwnership',
      'inst.mis_code as misCode', 'st.code as stateCode', 'u.training_mode as trainingMode', 'u.status as unitStatus',
      'pol.domicile_rule as domicileRule', 'pol.medical_rule as medicalRule', 'pol.dst_min_age_years as dstMinAgeYears',
    ])
    .where('b.id', '=', batchId)
    .where('b.institute_id', '=', instId)
    .where('b.organization_id', '=', orgId);
  if (lock) q = q.forUpdate();
  const row = await q.executeTakeFirst();
  if (!row) throw notFound('Batch');
  return {
    ...row,
    batchId: Number(row.batchId),
    instituteId: Number(row.instituteId),
    tradeUnitId: Number(row.tradeUnitId),
    tradeId: Number(row.tradeId),
    durationMonths: Number(row.durationMonths),
    minAgeYears: Number(row.minAgeYears),
    intakeId: Number(row.intakeId),
    sessionId: Number(row.sessionId),
    sessionYear: Number(row.sessionYear),
    batchCapacity: Number(row.batchCapacity),
    instituteStateId: Number(row.instituteStateId),
  };
}

const QUAL_RANK: Record<string, number> = {
  '8TH': 1, '10TH': 2, '12TH': 3, DIPLOMA: 4, GRADUATE: 5, GRADUATE_AND_ABOVE: 5,
};

function ageOn(dob: string, onDate: string): number {
  const [by, bm, bd] = dob.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = onDate.split('-').map(Number) as [number, number, number];
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age;
}

type TenthSubjects = 'SCIENCE_MATHS' | 'VOCATIONAL' | 'OTHER' | null;

type StudentEligibilityRow = {
  date_of_birth: string;
  sidh_highest_qualification: string;
};

/** Admission date inside the intake window, and the student old and qualified enough. */
async function assertEligibility(
  db: Database | Tx,
  batch: BatchContext,
  student: StudentEligibilityRow,
  onDate: string,
  isTransfer = false,
): Promise<void> {
  if (onDate < batch.admissionEndDate && batch.admissionStartDate !== null && onDate < batch.admissionStartDate) {
    throw new AppError(422, 'OUTSIDE_INTAKE_WINDOW', 'Date is before the admission window opens', { admission_start_date: batch.admissionStartDate, admission_end_date: batch.admissionEndDate });
  }
  if (onDate > batch.admissionEndDate && !isTransfer) {
    throw new AppError(422, 'OUTSIDE_INTAKE_WINDOW', 'Date is after the admission window closes', { admission_start_date: batch.admissionStartDate, admission_end_date: batch.admissionEndDate });
  }
  await assertAgeAndQualification(db, batch, student, onDate);
}

async function assertAgeAndQualification(db: Database | Tx, batch: BatchContext, student: StudentEligibilityRow, onDate: string): Promise<void> {
  const override = await db
    .selectFrom('state_trade_eligibility')
    .selectAll()
    .where('state_id', '=', batch.instituteStateId)
    .where('cts_trade_id', '=', batch.tradeId)
    .executeTakeFirst();
  let minAge = override?.min_age_years === null || override?.min_age_years === undefined ? batch.minAgeYears : Number(override.min_age_years);
  if (batch.trainingMode === 'DST' && batch.dstMinAgeYears !== null) minAge = Math.max(minAge, Number(batch.dstMinAgeYears));
  const minQual = override?.min_qualification ?? batch.minQualification;
  const cutoff = batch.ageCutoffDate ?? onDate;
  const age = ageOn(student.date_of_birth, cutoff);
  if (age < minAge) {
    throw new AppError(422, 'NOT_ELIGIBLE_AGE', `Minimum age is ${minAge} on ${cutoff}`, { age, min_age: minAge, cutoff_date: cutoff });
  }
  if ((QUAL_RANK[student.sidh_highest_qualification] ?? 0) < (QUAL_RANK[minQual] ?? 0)) {
    throw new AppError(422, 'NOT_ELIGIBLE_QUALIFICATION', `Minimum qualification is ${minQual}`, { highest_qualification: student.sidh_highest_qualification, min_qualification: minQual });
  }
}

/** Class 10 subjects the trade needs. A state may ask for Science and Mathematics where DGT does not. */
async function assertTenthSubjects(db: Database | Tx, batch: BatchContext, subjects: TenthSubjects): Promise<void> {
  let rule = batch.tenthSubjectRule;
  if (rule === 'ANY') {
    const state = await db.selectFrom('state_trade_eligibility').select('science_required').where('state_id', '=', batch.instituteStateId).where('cts_trade_id', '=', batch.tradeId).executeTakeFirst();
    if (!state?.science_required) return;
    rule = 'SCIENCE_MATHS';
  }
  if (subjects === null) throw new AppError(422, 'TENTH_SUBJECTS_REQUIRED', `${batch.tradeName} needs the class 10 subjects: enter them on the student first`);
  if (subjects === 'SCIENCE_MATHS' || (subjects === 'VOCATIONAL' && rule === 'SCIENCE_MATHS_OR_VOCATIONAL')) return;
  throw new AppError(422, 'NOT_ELIGIBLE_SCIENCE', `${batch.tradeName} needs class 10 with Science and Mathematics${rule === 'SCIENCE_MATHS' ? '' : ', or a vocational subject of the same sector'}`, { rule });
}

/** Seats of the State's counselling are for its residents where the State says so (Bihar: ITICAT prospectus 2026, section 5). */
function isResidentsSeat(batch: BatchContext, admissionMode: string): boolean {
  return batch.domicileRule === 'COUNSELLING_SEATS' && (admissionMode === 'ITICAT' || admissionMode === 'COUNSELLING');
}

/** ITICAT is the entrance test of Bihar. Its counselling has district and open seats; other States name their own pools. */
function assertCounselling(stateCode: string, a: { admission_mode: string; iticat_roll_number?: string | null; counselling_round: string; seat_pool: string }): void {
  if (a.admission_mode === 'ITICAT' && stateCode !== 'BR') {
    throw new AppError(422, 'ITICAT_ONLY_BIHAR', 'ITICAT is the entrance test of Bihar; choose Counselling or Merit for an ITI of another state');
  }
  if (a.admission_mode === 'ITICAT' && !a.iticat_roll_number) {
    throw new AppError(422, 'ITICAT_ROLL_REQUIRED', 'ITICAT admissions need the ITICAT roll number', { constraint: 'chk_adm_iticat' });
  }
  if (a.admission_mode !== 'ITICAT' && a.admission_mode !== 'COUNSELLING') return;
  if (a.counselling_round === 'NOT_APPLICABLE') {
    throw new AppError(422, 'COUNSELLING_DETAILS_REQUIRED', 'Counselling admissions need the counselling round', { constraint: 'chk_adm_counselling' });
  }
  if (stateCode === 'BR' && !['DISTRICT', 'OPEN'].includes(a.seat_pool)) {
    throw new AppError(422, 'COUNSELLING_DETAILS_REQUIRED', 'ITICAT / counselling admissions need a counselling round and a DISTRICT or OPEN seat pool', { constraint: 'chk_adm_counselling' });
  }
}

function assertDomicile(batch: BatchContext, admissionMode: string, domicileStateId: number | null): void {
  if (!isResidentsSeat(batch, admissionMode)) return;
  if (domicileStateId === null) throw new AppError(422, 'DOMICILE_REQUIRED', 'Enter the domicile state of the student first; these seats are for permanent residents of the state of the ITI');
  if (Number(domicileStateId) !== batch.instituteStateId) throw new AppError(422, 'NOT_DOMICILED', 'These seats are for permanent residents of the state of the ITI');
}

interface ChecklistRow {
  doc_type: string;
  required: boolean;
  status: 'VERIFIED' | 'UPLOADED' | 'REJECTED' | 'MISSING';
}

/**
 * Documents an admission needs, and how far they are. Aadhaar is listed but never required: DGT lets a
 * trainee refuse it and be verified at a Nodal ITI.
 */
async function documentChecklist(
  db: Database | Tx,
  batch: BatchContext,
  admission: { student_id: number; seat_category_id: number; horizontal_quota_id: number | null; admission_mode: string },
): Promise<ChecklistRow[]> {
  const student = await db.selectFrom('students').select('is_pwd').where('id', '=', admission.student_id).executeTakeFirstOrThrow();
  const category = await db.selectFrom('reservation_categories').select(['code', 'sidh_category']).where('id', '=', admission.seat_category_id).executeTakeFirstOrThrow();
  const quota = admission.horizontal_quota_id === null ? undefined : await db.selectFrom('horizontal_quotas').select('is_disability').where('id', '=', admission.horizontal_quota_id).executeTakeFirst();
  const needed: [string, boolean][] = [
    ['MARKSHEET', true],
    ['CASTE', ['SC', 'ST', 'OBC'].includes(category.sidh_category)],
    ['EWS', category.code === 'EWS'],
    ['PWD', Boolean(student.is_pwd) || Boolean(quota?.is_disability)],
    ['RESIDENCE', batch.domicileRule === 'CERTIFICATE' || isResidentsSeat(batch, admission.admission_mode)],
  ];
  const documents = await db.selectFrom('student_documents').select(['doc_type', 'status']).where('student_id', '=', admission.student_id).execute();
  const statusOf = (type: string): ChecklistRow['status'] => {
    const found = documents.filter((d) => d.doc_type === type).map((d) => d.status);
    return (['VERIFIED', 'UPLOADED', 'REJECTED'] as const).find((s) => found.includes(s)) ?? 'MISSING';
  };
  return [
    ...needed.filter(([, required]) => required).map(([doc_type]) => ({ doc_type, required: true, status: statusOf(doc_type) })),
    ...['PHOTO', 'AADHAAR'].map((doc_type) => ({ doc_type, required: false, status: statusOf(doc_type) })),
  ];
}

async function seatCapacity(db: Database | Tx, batch: BatchContext, lock = false): Promise<number> {
  let q = db
    .selectFrom('trade_unit_seat_matrix')
    .select(['id', 'seats_in_matrix'])
    .where('institute_id', '=', batch.instituteId)
    .where('trade_unit_id', '=', batch.tradeUnitId)
    .where('academic_session_id', '=', batch.sessionId);
  if (lock) q = q.forUpdate();
  const matrix = await q.executeTakeFirst();
  if (!matrix) {
    throw new AppError(422, 'SEAT_MATRIX_REQUIRED', 'This trade unit is not in the seat matrix of the session; enter the SIDH seat matrix first', { trade_unit_id: batch.tradeUnitId, academic_session_id: batch.sessionId });
  }
  return Number(matrix.seats_in_matrix);
}

async function countOccupiedSeats(db: Database | Tx, batchId: number): Promise<number> {
  const row = await db
    .selectFrom('admissions')
    .select(({ fn }) => fn.countAll<number>().as('n'))
    .where('batch_id', '=', batchId)
    .where('status', 'in', ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'])
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

async function assertSeatAvailable(db: Database | Tx, batch: BatchContext, incoming: boolean, lock = false): Promise<void> {
  await assertInstituteActive(db, batch.instituteId);
  // A unit can be suspended or lose its affiliation after the batch was made.
  if (batch.unitStatus !== 'ACTIVE') throw new AppError(422, 'UNIT_NOT_ACTIVE', 'Trade unit must be active');
  if (lock) {
    // Lock the batch row so concurrent submissions/approvals for the same batch serialize.
    await db.selectFrom('batches').select('id').where('id', '=', batch.batchId).forUpdate().executeTakeFirst();
  }
  const capacity = await seatCapacity(db, batch, lock);
  const occupied = await countOccupiedSeats(db, batch.batchId);
  const needed = incoming ? occupied + 1 : occupied;
  if (needed > capacity) {
    throw new AppError(409, 'SEATS_FULL', 'No seats are available in this batch', { capacity, occupied });
  }
}

async function lockAdmission(tx: Tx, orgId: number, instId: number, admissionId: number): Promise<Selectable<Admissions>> {
  const admission = await tx.selectFrom('admissions').selectAll().where('id', '=', admissionId).where('organization_id', '=', orgId).where('institute_id', '=', instId).forUpdate().executeTakeFirst();
  if (!admission) throw notFound('Admission');
  return admission;
}

async function addAdmissionHistory(
  tx: Tx,
  input: { orgId: number; instId: number; admissionId: number; from: string | null; to: string; remarks?: string | null; changedBy: number },
): Promise<void> {
  await tx
    .insertInto('admission_status_history')
    .values({
      organization_id: input.orgId,
      institute_id: input.instId,
      admission_id: input.admissionId,
      from_status: input.from,
      to_status: input.to,
      remarks: input.remarks ?? null,
      changed_by: input.changedBy,
    })
    .execute();
}

async function addEnrollmentHistory(
  tx: Tx,
  input: { orgId: number; instId: number; enrollmentId: number; from: string | null; to: string; courseYear: number; reason?: string | null; changedBy: number },
): Promise<void> {
  await tx
    .insertInto('enrollment_status_history')
    .values({
      organization_id: input.orgId,
      institute_id: input.instId,
      enrollment_id: input.enrollmentId,
      from_status: input.from,
      to_status: input.to,
      from_course_year: input.courseYear,
      to_course_year: input.courseYear,
      reason: input.reason ?? null,
      changed_by: input.changedBy,
    })
    .execute();
}

export async function loadStudent(db: Database | Tx, orgId: number, studentId: number, lock = false) {
  let q = db.selectFrom('students').selectAll().where('id', '=', studentId).where('organization_id', '=', orgId);
  if (lock) q = q.forUpdate();
  const student = await q.executeTakeFirst();
  if (!student) throw notFound('Student');
  return student;
}

/** A closed institute takes in nobody; its trainees can still finish, leave or move to another institute. */
async function assertInstituteActive(db: Database | Tx, instId: number): Promise<void> {
  const inst = await db.selectFrom('institutes').select('status').where('id', '=', instId).executeTakeFirstOrThrow();
  if (inst.status !== 'ACTIVE') throw new AppError(422, 'INSTITUTE_INACTIVE', 'This institute is inactive; it takes no new batches or admissions');
}

/** The photo and the signature shown with the student follow the uploaded documents. */
const STUDENT_PICTURE = { PHOTO: 'photo_file_id', SIGNATURE: 'signature_file_id' } as const;
async function showPicture(tx: Tx, studentId: number, docType: string, fileId: number, use: boolean): Promise<void> {
  const column = STUDENT_PICTURE[docType as keyof typeof STUDENT_PICTURE];
  if (!column) return;
  let q = tx.updateTable('students').set({ [column]: use ? fileId : null }).where('id', '=', studentId);
  if (!use) q = q.where(column, '=', fileId);
  await q.execute();
}

/**
 * Another institute's trainee can be admitted here (a transfer, or a new course) only by someone who may
 * also see that trainee there; the admission shows the trainee's personal details.
 */
async function assertCanUseStudent(db: Database, userId: number, orgId: number, instId: number, homeInstituteId: number): Promise<void> {
  if (homeInstituteId === instId) return;
  const access = await loadAccess(db, userId, orgId, null);
  const reachable = access.orgWide || access.instituteIds!.includes(homeInstituteId);
  if (reachable && (await loadAccess(db, userId, orgId, homeInstituteId)).permissions.has('admission.view')) return;
  throw new AppError(403, 'STUDENT_IN_OTHER_INSTITUTE', 'This trainee belongs to another institute; ask an organization administrator to create this admission');
}

interface EligibilityDetails extends StudentEligibilityRow {
  tenth_subjects: TenthSubjects;
  domicile_state_id: number | null;
}

/**
 * Corrected details must still fit every open admission of the student. Only what changed is checked, and
 * details that were empty until now may always be filled in: older admissions were approved without them.
 */
async function assertStillEligible(tx: Tx, orgId: number, studentId: number, before: EligibilityDetails, next: EligibilityDetails): Promise<void> {
  const ageOrQualification = next.date_of_birth !== before.date_of_birth || next.sidh_highest_qualification !== before.sidh_highest_qualification;
  const subjects = before.tenth_subjects !== null && next.tenth_subjects !== before.tenth_subjects;
  const domicile = before.domicile_state_id !== null && Number(next.domicile_state_id) !== Number(before.domicile_state_id);
  if (!ageOrQualification && !subjects && !domicile) return;
  const open = await tx
    .selectFrom('admissions')
    .select(['id', 'institute_id', 'batch_id', 'application_date', 'admission_date', 'admission_mode'])
    .where('organization_id', '=', orgId)
    .where('student_id', '=', studentId)
    .where('status', 'in', ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'])
    .execute();
  for (const a of open) {
    const batch = await getBatchContext(tx, orgId, Number(a.institute_id), Number(a.batch_id));
    if (ageOrQualification) await assertAgeAndQualification(tx, batch, next, a.admission_date ?? a.application_date);
    if (subjects) await assertTenthSubjects(tx, batch, next.tenth_subjects);
    if (domicile) assertDomicile(batch, a.admission_mode, next.domicile_state_id);
  }
}

export function admissionRoutes(app: FastifyInstance, config: Config) {
  // ================= Students =================
  app.get('/orgs/:orgId/students', async (request) => {
    const { orgId } = z.object({ orgId: id }).parse(request.params);
    const query = studentQuery.parse(request.query);
    const user = requireUser(request);
    let scope: number[] | null;
    if (query.institute_id) {
      await authorize(request, orgId, query.institute_id, 'admission.view');
      scope = [query.institute_id];
    } else {
      scope = await studentListInstituteScope(app.db, user.id, orgId);
    }
    let q = app.db
      .selectFrom('students as s')
      .leftJoin('enrollments as e', (j) => j.onRef('e.live_student_id', '=', 's.id').onRef('e.organization_id', '=', 's.organization_id'))
      .select([
        's.id', 's.organization_id', 's.home_institute_id', 's.student_code', 's.full_name', 's.full_name_hi',
        's.father_name', 's.mother_name', 's.date_of_birth', 's.gender', 's.reservation_category_id',
        's.is_ews', 's.is_pwd', 's.pwd_category', 's.sidh_highest_qualification', 's.tenth_subjects', 's.aadhaar_last4',
        's.apaar_id', 's.mobile', 's.email', 's.village_city', 's.district_id', 's.state_id', 's.domicile_state_id',
        's.created_at', 's.updated_at',
        'e.id as enrollment_id', 'e.status as enrollment_status', 'e.institute_id as enrollment_institute_id',
      ])
      .where('s.organization_id', '=', orgId);
    if (scope !== null) q = q.where('s.home_institute_id', 'in', scope);
    if (query.q) {
      const term = `%${query.q.replace(/[%_]/g, '\\$&')}%`;
      q = q.where((eb) =>
        eb.or([
          eb('s.full_name', 'like', term),
          eb('s.father_name', 'like', term),
          eb('s.mobile', 'like', term),
          eb('s.student_code', 'like', term),
        ]),
      );
    }
    const { total } = await q.clearSelect().select(({ fn }) => fn.countAll<number>().as('total')).executeTakeFirstOrThrow();
    const students = await q.orderBy('s.full_name').orderBy('s.id').limit(query.limit ?? 50).offset(query.offset ?? 0).execute();
    return { students, total: Number(total) };
  });

  app.post('/orgs/:orgId/students', async (request, reply) => {
    const { orgId } = z.object({ orgId: id }).parse(request.params);
    const body = studentBody.parse(request.body);
    const { user } = await authorize(request, orgId, body.home_institute_id, 'admission.manage');
    const isPwd = body.is_pwd ?? false;
    if (isPwd !== (body.pwd_category != null)) {
      throw new AppError(422, 'PWD_CATEGORY_REQUIRED', 'pwd_category is required exactly when is_pwd is true', { constraint: 'chk_student_pwd' });
    }
    const category = await app.db.selectFrom('reservation_categories').select(['id', 'state_id']).where('id', '=', body.reservation_category_id).executeTakeFirst();
    if (!category || (category.state_id !== null && Number(category.state_id) !== body.state_id)) {
      throw new AppError(422, 'INVALID_CATEGORY', 'Reservation category does not belong to the student state');
    }
    const studentId = await inTransaction(app.db, async (tx) => {
      const inst = await tx.selectFrom('institutes').select('mis_code').where('id', '=', body.home_institute_id).where('organization_id', '=', orgId).executeTakeFirstOrThrow();
      const today = indianDate();
      const studentCode = body.student_code ?? await nextDocumentNumber(tx, {
        orgId, instId: body.home_institute_id, docType: 'STUDENT',
        prefix: docPrefix('STU', inst.mis_code, today), date: today,
      });
      const { student_code: _code, apaar_consent_at, is_ews, is_pwd: _pwd, ...rest } = body;
      const newId = insertedId(
        await tx
          .insertInto('students')
          .values({
            ...rest,
            student_code: studentCode,
            organization_id: orgId,
            is_ews: Number(is_ews ?? false),
            is_pwd: Number(isPwd),
            apaar_consent_at: toDateTime(apaar_consent_at),
            created_by: user.id,
          })
          .executeTakeFirstOrThrow(),
      );
      await audit(tx, request, { organizationId: orgId, instituteId: body.home_institute_id, action: 'STUDENT_CREATED', entityType: 'student', entityId: newId, newData: { ...body, aadhaar_vault_ref: body.aadhaar_vault_ref ? '[vault]' : null } });
      return newId;
    });
    return reply.status(201).send({ studentId, studentCode: (await app.db.selectFrom('students').select('student_code').where('id', '=', studentId).executeTakeFirstOrThrow()).student_code });
  });

  app.get('/orgs/:orgId/students/:studentId', async (request) => {
    const { orgId, studentId } = studentParams.parse(request.params);
    const student = await loadStudent(app.db, orgId, studentId);
    await authorize(request, orgId, Number(student.home_institute_id), 'admission.view');
    const documents = await app.db
      .selectFrom('student_documents as d')
      .innerJoin('files as f', (j) => j.onRef('f.id', '=', 'd.file_id').onRef('f.organization_id', '=', 'd.organization_id'))
      .select(['d.id', 'd.doc_type', 'd.document_number', 'd.issued_by', 'd.issue_date', 'd.status', 'd.remarks', 'd.verified_at', 'd.created_at', 'f.id as file_id', 'f.original_name', 'f.mime_type', 'f.size_bytes'])
      .where('d.organization_id', '=', orgId)
      .where('d.student_id', '=', studentId)
      .orderBy('d.id', 'desc')
      .execute();
    const qualifications = await app.db
      .selectFrom('student_qualifications')
      .select(['id', 'level', 'board_university', 'institution_name', 'passing_year', 'roll_number', 'result_type', 'marks_obtained', 'max_marks', 'cgpa', 'grade', 'percentage', 'certificate_file_id', 'verified_at'])
      .where('organization_id', '=', orgId)
      .where('student_id', '=', studentId)
      .orderBy('passing_year')
      .orderBy('id')
      .execute();
    const link = (fileId: number | bigint | null) => (fileId === null ? null : signedFileUrl(Number(fileId), config).url);
    return { student: studentView(student), documents, qualifications, photo_url: link(student.photo_file_id), signature_url: link(student.signature_file_id) };
  });

  app.patch('/orgs/:orgId/students/:studentId', async (request) => {
    const { orgId, studentId } = studentParams.parse(request.params);
    const before = await loadStudent(app.db, orgId, studentId);
    await authorize(request, orgId, Number(before.home_institute_id), 'admission.manage');
    const changes = defined(studentUpdate.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    if (changes.reservation_category_id !== undefined || changes.state_id !== undefined) {
      const stateId = changes.state_id ?? Number(before.state_id);
      const categoryId = changes.reservation_category_id ?? Number(before.reservation_category_id);
      const category = await app.db.selectFrom('reservation_categories').select(['id', 'state_id']).where('id', '=', categoryId).executeTakeFirst();
      if (!category || (category.state_id !== null && Number(category.state_id) !== stateId)) {
        throw new AppError(422, 'INVALID_CATEGORY', 'Reservation category does not belong to the student state');
      }
    }
    const nextIsPwd = changes.is_pwd ?? before.is_pwd === 1;
    const nextPwdCategory = changes.pwd_category === undefined ? before.pwd_category : changes.pwd_category;
    if (nextIsPwd !== (nextPwdCategory != null)) {
      throw new AppError(422, 'PWD_CATEGORY_REQUIRED', 'pwd_category is required exactly when is_pwd is true', { constraint: 'chk_student_pwd' });
    }
    const patch: Record<string, unknown> = { ...changes };
    if (changes.is_ews !== undefined) patch.is_ews = Number(changes.is_ews);
    if (changes.is_pwd !== undefined) patch.is_pwd = Number(changes.is_pwd);
    if (changes.apaar_consent_at !== undefined) patch.apaar_consent_at = toDateTime(changes.apaar_consent_at);
    await inTransaction(app.db, async (tx) => {
      // Submitting and approving lock the same row, so neither can work with the old values meanwhile.
      const current = await loadStudent(tx, orgId, studentId, true);
      await assertStillEligible(tx, orgId, studentId, current, {
        date_of_birth: changes.date_of_birth ?? current.date_of_birth,
        sidh_highest_qualification: changes.sidh_highest_qualification ?? current.sidh_highest_qualification,
        tenth_subjects: changes.tenth_subjects === undefined ? current.tenth_subjects : changes.tenth_subjects,
        domicile_state_id: changes.domicile_state_id === undefined ? current.domicile_state_id : changes.domicile_state_id,
      });
      await tx.updateTable('students').set(patch as never).where('id', '=', studentId).where('organization_id', '=', orgId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: Number(before.home_institute_id), action: 'STUDENT_UPDATED', entityType: 'student', entityId: studentId, oldData: studentView(before), newData: { ...changes, aadhaar_vault_ref: changes.aadhaar_vault_ref ? '[vault]' : changes.aadhaar_vault_ref } });
    });
    return { ok: true };
  });

  // ================= Documents =================
  // Base64 makes a file about a third larger, so this route needs more than the API's 1 MB default.
  app.post('/orgs/:orgId/students/:studentId/documents', { bodyLimit: uploadBodyLimit(config) }, async (request, reply) => {
    const { orgId, studentId } = studentParams.parse(request.params);
    const student = await loadStudent(app.db, orgId, studentId);
    const { user } = await authorize(request, orgId, Number(student.home_institute_id), 'admission.manage');
    const body = documentBody.parse(request.body);
    if (body.doc_type === 'AADHAAR' && body.document_number) {
      throw new AppError(422, 'AADHAAR_NUMBER_NOT_STORED', 'Do not store the Aadhaar number in document_number; use the vault reference and last 4 digits on the student');
    }
    const file = await storeUpload(config, `${orgId}/${studentId}`, body.original_name, body.content_base64);

    const docId = await inTransaction(app.db, async (tx) => {
      const fileId = insertedId(
        await tx
          .insertInto('files')
          .values({
            organization_id: orgId,
            institute_id: Number(student.home_institute_id),
            ...file,
            uploaded_by: user.id,
          })
          .executeTakeFirstOrThrow(),
      );
      const newId = insertedId(
        await tx
          .insertInto('student_documents')
          .values({
            organization_id: orgId,
            student_id: studentId,
            doc_type: body.doc_type,
            document_number: body.document_number ?? null,
            issued_by: body.issued_by ?? null,
            issue_date: body.issue_date ?? null,
            remarks: body.remarks ?? null,
            file_id: fileId,
            status: 'UPLOADED',
          })
          .executeTakeFirstOrThrow(),
      );
      if (file.mime_type !== 'application/pdf') await showPicture(tx, studentId, body.doc_type, fileId, true);
      await audit(tx, request, { organizationId: orgId, instituteId: Number(student.home_institute_id), action: 'STUDENT_DOCUMENT_UPLOADED', entityType: 'student_document', entityId: newId, newData: { ...body, content_base64: undefined, mime_type: file.mime_type, fileId, sha256: file.sha256 } });
      return newId;
    });
    return reply.status(201).send({ documentId: docId });
  });

  app.get('/orgs/:orgId/students/:studentId/documents', async (request) => {
    const { orgId, studentId } = studentParams.parse(request.params);
    const student = await loadStudent(app.db, orgId, studentId);
    await authorize(request, orgId, Number(student.home_institute_id), 'admission.view');
    const documents = await app.db
      .selectFrom('student_documents as d')
      .innerJoin('files as f', (j) => j.onRef('f.id', '=', 'd.file_id').onRef('f.organization_id', '=', 'd.organization_id'))
      .select(['d.id', 'd.doc_type', 'd.document_number', 'd.issued_by', 'd.issue_date', 'd.status', 'd.remarks', 'd.verified_at', 'd.created_at', 'f.id as file_id', 'f.original_name', 'f.mime_type', 'f.size_bytes'])
      .where('d.organization_id', '=', orgId)
      .where('d.student_id', '=', studentId)
      .orderBy('d.id', 'desc')
      .execute();
    return { documents };
  });

  app.patch('/orgs/:orgId/students/:studentId/documents/:docId', async (request) => {
    const { orgId, studentId, docId } = documentParams.parse(request.params);
    const student = await loadStudent(app.db, orgId, studentId);
    const { user } = await authorize(request, orgId, Number(student.home_institute_id), 'admission.manage');
    const body = documentUpdate.parse(request.body);
    const before = await app.db
      .selectFrom('student_documents')
      .selectAll()
      .where('id', '=', docId)
      .where('organization_id', '=', orgId)
      .where('student_id', '=', studentId)
      .executeTakeFirst();
    if (!before) throw notFound('Document');
    await inTransaction(app.db, async (tx) => {
      await tx
        .updateTable('student_documents')
        .set({
          status: body.status,
          remarks: body.remarks === undefined ? before.remarks : body.remarks,
          verified_by: body.status === 'VERIFIED' ? user.id : null,
          verified_at: body.status === 'VERIFIED' ? sql<Date>`UTC_TIMESTAMP()` : null,
        })
        .where('id', '=', docId)
        .execute();
      if (body.status === 'REJECTED') await showPicture(tx, studentId, before.doc_type, Number(before.file_id), false);
      await audit(tx, request, { organizationId: orgId, instituteId: Number(student.home_institute_id), action: 'STUDENT_DOCUMENT_UPDATED', entityType: 'student_document', entityId: docId, oldData: before, newData: body });
    });
    return { ok: true };
  });

  app.get('/orgs/:orgId/students/:studentId/documents/:docId/url', async (request) => {
    const { orgId, studentId, docId } = documentParams.parse(request.params);
    const student = await loadStudent(app.db, orgId, studentId);
    await authorize(request, orgId, Number(student.home_institute_id), 'admission.view');
    const doc = await app.db
      .selectFrom('student_documents')
      .select(['id', 'file_id'])
      .where('id', '=', docId)
      .where('organization_id', '=', orgId)
      .where('student_id', '=', studentId)
      .executeTakeFirst();
    if (!doc) throw notFound('Document');
    return { ...signedFileUrl(Number(doc.file_id), config), file_id: Number(doc.file_id) };
  });

  // ================= Batches =================
  app.get('/orgs/:orgId/institutes/:instId/batches', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'admission.view');
    const batches = await app.db
      .selectFrom('batches as b')
      .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .innerJoin('academic_intakes as i', 'i.id', 'b.academic_intake_id')
      .innerJoin('academic_sessions as s', 's.id', 'i.academic_session_id')
      .select([
        'b.id', 'b.institute_id', 'b.trade_unit_id', 'b.academic_intake_id', 'b.batch_code', 'b.seat_capacity', 'b.created_at',
        't.name as trade_name', 't.duration_months', 'u.unit_no', 'u.sidh_shift_no',
        'i.training_pattern', 'i.admission_start_date', 'i.admission_end_date', 'i.training_start_date', 'i.training_period_end_date', 's.label as session_label',
      ])
      // Nobody sets a batch running or finished by hand: it follows from its trainees and the day training starts.
      .select((eb) => {
        const trainees = (statuses: ('PROVISIONAL' | 'ACTIVE' | 'COMPLETED')[]) => eb.exists(
          eb.selectFrom('enrollments as e').select('e.id').whereRef('e.institute_id', '=', 'b.institute_id').whereRef('e.batch_id', '=', 'b.id').where('e.status', 'in', statuses),
        );
        return eb.case()
          .when('b.status', '=', 'CANCELLED').then('CANCELLED')
          .when(eb.and([trainees(['PROVISIONAL', 'ACTIVE']), eb('i.training_start_date', '<=', indianDate())])).then('ACTIVE')
          .when(eb.and([trainees(['COMPLETED']), eb.not(trainees(['PROVISIONAL', 'ACTIVE']))])).then('COMPLETED')
          .else('PLANNED').end().as('status');
      })
      .where('b.institute_id', '=', instId)
      .where('b.organization_id', '=', orgId)
      .orderBy('s.session_year', 'desc')
      .orderBy('t.name')
      .orderBy('b.batch_code')
      .execute();
    return { batches };
  });

  app.post('/orgs/:orgId/institutes/:instId/batches', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'admission.manage');
    const body = batchBody.parse(request.body);
    await assertInstituteActive(app.db, instId);
    const unit = await app.db
      .selectFrom('trade_units as u')
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .select(['u.id', 'u.unit_no', 'u.sanctioned_seats', 'u.status', 't.dgt_trade_code', 't.duration_months'])
      .where('u.id', '=', body.trade_unit_id)
      .where('u.institute_id', '=', instId)
      .where('u.organization_id', '=', orgId)
      .executeTakeFirst();
    if (!unit) throw new AppError(422, 'UNKNOWN_TRADE_UNIT', 'Trade unit not found in this institute');
    if (unit.status !== 'ACTIVE') throw new AppError(422, 'UNIT_NOT_ACTIVE', 'Trade unit must be active');
    const intake = await app.db.selectFrom('academic_intakes').selectAll().where('id', '=', body.academic_intake_id).executeTakeFirst();
    if (!intake) throw new AppError(422, 'UNKNOWN_INTAKE', 'Academic intake not found');
    const matrix = await app.db
      .selectFrom('trade_unit_seat_matrix')
      .select('seats_in_matrix')
      .where('institute_id', '=', instId)
      .where('trade_unit_id', '=', body.trade_unit_id)
      .where('academic_session_id', '=', intake.academic_session_id)
      .executeTakeFirst();
    const defaultCapacity = matrix && Number(matrix.seats_in_matrix) > 0 ? Number(matrix.seats_in_matrix) : Number(unit.sanctioned_seats);
    const capacity = body.seat_capacity ?? defaultCapacity;
    if (capacity > Number(unit.sanctioned_seats)) {
      throw new AppError(422, 'CAPACITY_ABOVE_SANCTIONED', 'Batch capacity cannot exceed the sanctioned seats', { sanctioned_seats: Number(unit.sanctioned_seats) });
    }
    const batchCode = body.batch_code ?? `${unit.unit_no}-${unit.dgt_trade_code}-${intake.id}`.slice(0, 50);
    const batchId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(
        await tx
          .insertInto('batches')
          .values({
            organization_id: orgId,
            institute_id: instId,
            trade_unit_id: body.trade_unit_id,
            academic_intake_id: intake.id,
            batch_code: batchCode,
            seat_capacity: capacity,
            status: 'PLANNED',
          })
          .executeTakeFirstOrThrow(),
      );
      await tx
        .insertInto('batch_course_years')
        .values({
          organization_id: orgId,
          institute_id: instId,
          batch_id: newId,
          course_year: 1,
          academic_intake_id: intake.id,
          training_start_date: intake.training_start_date,
          expected_end_date: intake.training_period_end_date,
          planning_status: 'CONFIRMED',
        })
        .execute();
      if (Number(unit.duration_months) > 12) {
        await tx
          .insertInto('batch_course_years')
          .values({ organization_id: orgId, institute_id: instId, batch_id: newId, course_year: 2, academic_intake_id: null, planning_status: 'PLANNED' })
          .execute();
      }
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'BATCH_CREATED', entityType: 'batch', entityId: newId, newData: { ...body, batch_code: batchCode, seat_capacity: capacity }, });
      return newId;
    });
    return reply.status(201).send({ batchId, batchCode });
  });

  // ================= Admissions =================
  app.get('/orgs/:orgId/institutes/:instId/admissions', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'admission.view');
    const query = z.object({
      status: z.enum(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'APPROVED', 'REJECTED', 'CANCELLED']).optional(),
      batch_id: id.optional(),
    }).parse(request.query);
    let q = app.db
      .selectFrom('admissions as a')
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'a.student_id').onRef('s.organization_id', '=', 'a.organization_id'))
      .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'a.batch_id').onRef('b.institute_id', '=', 'a.institute_id'))
      .innerJoin('trade_units as u', 'u.id', 'b.trade_unit_id')
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .leftJoin('enrollments as e', (j) => j.onRef('e.admission_id', '=', 'a.id').onRef('e.institute_id', '=', 'a.institute_id'))
      .select([
        'a.id', 'a.institute_id', 'a.student_id', 'a.batch_id', 'a.application_number', 'a.state_reg_number', 'a.trainee_type',
        'a.application_date', 'a.admission_date', 'a.admission_mode', 'a.iticat_roll_number', 'a.merit_rank',
        'a.seat_category_id', 'a.horizontal_quota_id', 'a.seat_pool', 'a.counselling_round', 'a.status',
        'a.reviewed_at', 'a.review_remarks', 'a.created_at', 'a.updated_at',
        's.student_code', 's.full_name as student_name', 's.mobile', 'b.batch_code', 't.name as trade_name',
        'e.id as enrollment_id', 'e.status as enrollment_status',
      ])
      .where('a.organization_id', '=', orgId)
      .where('a.institute_id', '=', instId)
      .orderBy('a.created_at', 'desc');
    if (query.status) q = q.where('a.status', '=', query.status);
    if (query.batch_id) q = q.where('a.batch_id', '=', query.batch_id);
    return { admissions: await q.execute() };
  });

  app.post('/orgs/:orgId/institutes/:instId/admissions', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.manage');
    const body = admissionBody.parse(request.body);
    await assertInstituteActive(app.db, instId);
    const student = await loadStudent(app.db, orgId, body.student_id);
    await assertCanUseStudent(app.db, user.id, orgId, instId, Number(student.home_institute_id));
    const batch = await getBatchContext(app.db, orgId, instId, body.batch_id);
    const applicationDate = body.application_date ?? indianDate();
    const seatPool = body.seat_pool ?? 'NOT_APPLICABLE';
    const counsellingRound = body.counselling_round ?? 'NOT_APPLICABLE';
    assertCounselling(batch.stateCode, { ...body, seat_pool: seatPool, counselling_round: counsellingRound });
    if (seatPool === 'DISTRICT' && !body.seat_district_id) {
      throw new AppError(422, 'SEAT_DISTRICT_REQUIRED', 'District seat pool needs the seat district', { constraint: 'chk_adm_district_pool' });
    }
    await assertCategoryAndQuota(app.db, batch.instituteStateId, body.seat_category_id, body.horizontal_quota_id ?? null, batch.sessionYear);

    const admissionId = await inTransaction(app.db, async (tx) => {
      const applicationNumber = body.application_number ?? await nextDocumentNumber(tx, {
        orgId, instId, docType: 'APPLICATION', prefix: docPrefix('APP', batch.misCode, applicationDate), date: applicationDate,
      });
      const { application_number: _appNo, student_id: _sid, ...rest } = body;
      const newId = insertedId(
        await tx
          .insertInto('admissions')
          .values({
            ...rest,
            organization_id: orgId,
            institute_id: instId,
            student_id: body.student_id,
            application_number: applicationNumber,
            application_date: applicationDate,
            trainee_type: body.trainee_type ?? 'REGULAR',
            seat_pool: seatPool,
            counselling_round: counsellingRound,
            status: 'DRAFT',
            created_by: user.id,
          })
          .executeTakeFirstOrThrow(),
      );
      await addAdmissionHistory(tx, { orgId, instId, admissionId: newId, from: null, to: 'DRAFT', changedBy: user.id });
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'ADMISSION_CREATED', entityType: 'admission', entityId: newId, newData: { ...body, application_number: applicationNumber } });
      return newId;
    });
    return reply.status(201).send({ admissionId });
  });

  app.get('/orgs/:orgId/institutes/:instId/admissions/:admissionId', async (request) => {
    const { orgId, instId, admissionId } = admissionParams.parse(request.params);
    await authorize(request, orgId, instId, 'admission.view');
    const admission = await app.db
      .selectFrom('admissions as a')
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'a.student_id').onRef('s.organization_id', '=', 'a.organization_id'))
      .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'a.batch_id').onRef('b.institute_id', '=', 'a.institute_id'))
      .selectAll('a')
      .select([
        's.student_code', 's.full_name as student_name', 's.father_name', 's.mother_name', 's.date_of_birth', 's.gender',
        's.mobile', 's.aadhaar_last4', 's.sidh_highest_qualification', 'b.batch_code',
      ])
      .where('a.id', '=', admissionId)
      .where('a.organization_id', '=', orgId)
      .where('a.institute_id', '=', instId)
      .executeTakeFirst();
    if (!admission) throw notFound('Admission');
    const history = await app.db
      .selectFrom('admission_status_history')
      .selectAll()
      .where('admission_id', '=', admissionId)
      .where('institute_id', '=', instId)
      .orderBy('changed_at', 'desc')
      .orderBy('id', 'desc')
      .execute();
    const documents = await documentChecklist(app.db, await getBatchContext(app.db, orgId, instId, Number(admission.batch_id)), admission);
    return { admission, statusHistory: history, documents };
  });

  app.patch('/orgs/:orgId/institutes/:instId/admissions/:admissionId', async (request) => {
    const { orgId, instId, admissionId } = admissionParams.parse(request.params);
    await authorize(request, orgId, instId, 'admission.manage');
    const changes = defined(admissionUpdate.parse(request.body));
    if (Object.keys(changes).length === 0) throw new AppError(422, 'NOTHING_TO_UPDATE', 'No fields to update');
    await inTransaction(app.db, async (tx) => {
      const before = await lockAdmission(tx, orgId, instId, admissionId);
      if (!['DRAFT', 'RETURNED'].includes(before.status)) {
        throw new AppError(422, 'INVALID_STATUS', 'Only draft or returned admissions can be edited', { status: before.status });
      }
      if (changes.batch_id !== undefined) await getBatchContext(tx, orgId, instId, changes.batch_id);
      const nextBatch = changes.batch_id === undefined
        ? await getBatchContext(tx, orgId, instId, Number(before.batch_id))
        : await getBatchContext(tx, orgId, instId, changes.batch_id);
      await assertCategoryAndQuota(
        tx, nextBatch.instituteStateId,
        changes.seat_category_id ?? Number(before.seat_category_id),
        changes.horizontal_quota_id === undefined ? (before.horizontal_quota_id === null ? null : Number(before.horizontal_quota_id)) : changes.horizontal_quota_id,
        nextBatch.sessionYear,
      );
      assertCounselling(nextBatch.stateCode, { ...before, ...changes });
      await tx.updateTable('admissions').set(changes).where('id', '=', admissionId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'ADMISSION_UPDATED', entityType: 'admission', entityId: admissionId, oldData: before, newData: changes });
    });
    return { ok: true };
  });

  app.post('/orgs/:orgId/institutes/:instId/admissions/:admissionId/submit', async (request) => {
    const { orgId, instId, admissionId } = admissionParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.manage');
    await inTransaction(app.db, async (tx) => {
      const admission = await lockAdmission(tx, orgId, instId, admissionId);
      if (!['DRAFT', 'RETURNED'].includes(admission.status)) throw new AppError(422, 'INVALID_STATUS', 'Only draft or returned admissions can be submitted', { status: admission.status });
      const student = await loadStudent(tx, orgId, Number(admission.student_id), true);
      const batch = await getBatchContext(tx, orgId, instId, Number(admission.batch_id));
      await assertEligibility(tx, batch, student, admission.application_date, await comesByTransfer(tx, orgId, instId, Number(admission.student_id), batch));
      await assertTenthSubjects(tx, batch, student.tenth_subjects);
      assertDomicile(batch, admission.admission_mode, student.domicile_state_id);
      if (admission.trainee_type !== 'PRIVATE') await assertNotCertified(tx, orgId, Number(admission.student_id), batch.tradeId);
      if (admission.trainee_type === 'PRIVATE') await assertPrivateCandidate(tx, instId, batch.instituteOwnership);
      await assertSeatAvailable(tx, batch, true, true);
      await tx.updateTable('admissions').set({ status: 'SUBMITTED' }).where('id', '=', admissionId).execute();
      await addAdmissionHistory(tx, { orgId, instId, admissionId, from: admission.status, to: 'SUBMITTED', changedBy: user.id });
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'ADMISSION_SUBMITTED', entityType: 'admission', entityId: admissionId, oldData: { status: admission.status }, newData: { status: 'SUBMITTED' } });
    });
    return { ok: true, status: 'SUBMITTED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/admissions/:admissionId/review', async (request) => {
    const { orgId, instId, admissionId } = admissionParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.manage');
    await inTransaction(app.db, async (tx) => {
      const admission = await lockAdmission(tx, orgId, instId, admissionId);
      if (admission.status !== 'SUBMITTED') throw new AppError(422, 'INVALID_STATUS', 'Only submitted admissions can move under review', { status: admission.status });
      await tx.updateTable('admissions').set({ status: 'UNDER_REVIEW' }).where('id', '=', admissionId).execute();
      await addAdmissionHistory(tx, { orgId, instId, admissionId, from: admission.status, to: 'UNDER_REVIEW', changedBy: user.id });
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'ADMISSION_UNDER_REVIEW', entityType: 'admission', entityId: admissionId, oldData: { status: admission.status }, newData: { status: 'UNDER_REVIEW' } });
    });
    return { ok: true, status: 'UNDER_REVIEW' };
  });

  app.post('/orgs/:orgId/institutes/:instId/admissions/:admissionId/approve', async (request) => {
    const { orgId, instId, admissionId } = admissionParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.approve');
    const body = approveBody.parse(request.body ?? {});
    await inTransaction(app.db, async (tx) => {
      const admission = await lockAdmission(tx, orgId, instId, admissionId);
      if (!['SUBMITTED', 'UNDER_REVIEW'].includes(admission.status)) throw new AppError(422, 'INVALID_STATUS', 'Only submitted or under-review admissions can be approved', { status: admission.status });
      const admissionDate = body.admission_date ?? indianDate();
      const medicalFitOn = body.medical_fit_on === undefined ? admission.medical_fit_on : body.medical_fit_on;
      const medicalFileId = body.medical_certificate_file_id === undefined ? admission.medical_certificate_file_id : body.medical_certificate_file_id;
      const student = await loadStudent(tx, orgId, Number(admission.student_id), true);
      const batch = await getBatchContext(tx, orgId, instId, Number(admission.batch_id), true);
      await assertEligibility(tx, batch, student, admissionDate, await comesByTransfer(tx, orgId, instId, Number(admission.student_id), batch));
      await assertTenthSubjects(tx, batch, student.tenth_subjects);
      assertDomicile(batch, admission.admission_mode, student.domicile_state_id);
      if (admission.trainee_type !== 'PRIVATE') await assertNotCertified(tx, orgId, Number(admission.student_id), batch.tradeId);
      if (admission.trainee_type === 'PRIVATE') await assertPrivateCandidate(tx, instId, batch.instituteOwnership);
      await assertDstMou(tx, instId, batch.tradeUnitId, admissionDate);
      const needsMedical = batch.medicalRule === 'ALL_ITI' || (batch.medicalRule === 'GOVT_ITI' && batch.instituteOwnership === 'GOVT');
      if (needsMedical && !medicalFitOn) {
        throw new AppError(422, 'MEDICAL_FITNESS_REQUIRED', 'This state needs a medical fitness date before approval');
      }
      const pending = (await documentChecklist(tx, batch, admission)).filter((d) => d.required && d.status !== 'VERIFIED').map((d) => d.doc_type);
      if (pending.length > 0 && !body.missing_documents_reason) {
        throw new AppError(422, 'DOCUMENTS_PENDING', `Verify these documents first, or give a reason: ${pending.join(', ')}`, { documents: pending });
      }
      const documentsNote = pending.length > 0 ? `Documents pending (${pending.join(', ')}): ${body.missing_documents_reason}` : null;
      const historyRemarks = [body.remarks, documentsNote].filter(Boolean).join(' | ').slice(0, 500) || null;
      await assertSeatAvailable(tx, batch, false, true);
      await tx
        .updateTable('admissions')
        .set({
          status: 'APPROVED',
          admission_date: admissionDate,
          reviewed_by: user.id,
          reviewed_at: sql<Date>`UTC_TIMESTAMP()`,
          review_remarks: body.remarks ?? admission.review_remarks,
          medical_fit_on: medicalFitOn,
          medical_certificate_file_id: medicalFileId,
        })
        .where('id', '=', admissionId)
        .execute();
      await addAdmissionHistory(tx, { orgId, instId, admissionId, from: admission.status, to: 'APPROVED', remarks: historyRemarks, changedBy: user.id });
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'ADMISSION_APPROVED', entityType: 'admission', entityId: admissionId, oldData: { status: admission.status }, newData: { status: 'APPROVED', admission_date: admissionDate, remarks: body.remarks ?? null, pending_documents: pending, missing_documents_reason: body.missing_documents_reason ?? null } });
    });
    return { ok: true, status: 'APPROVED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/admissions/:admissionId/reject', async (request) => {
    const { orgId, instId, admissionId } = admissionParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.approve');
    const body = rejectBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const admission = await lockAdmission(tx, orgId, instId, admissionId);
      if (!['SUBMITTED', 'UNDER_REVIEW'].includes(admission.status)) throw new AppError(422, 'INVALID_STATUS', 'Only submitted or under-review admissions can be rejected', { status: admission.status });
      await tx
        .updateTable('admissions')
        .set({ status: 'REJECTED', reviewed_by: user.id, reviewed_at: sql<Date>`UTC_TIMESTAMP()`, review_remarks: body.reason })
        .where('id', '=', admissionId)
        .execute();
      await addAdmissionHistory(tx, { orgId, instId, admissionId, from: admission.status, to: 'REJECTED', remarks: body.reason, changedBy: user.id });
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'ADMISSION_REJECTED', entityType: 'admission', entityId: admissionId, oldData: { status: admission.status }, newData: { status: 'REJECTED', reason: body.reason } });
    });
    return { ok: true, status: 'REJECTED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/admissions/:admissionId/return', async (request) => {
    const { orgId, instId, admissionId } = admissionParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.approve');
    const body = returnBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const admission = await lockAdmission(tx, orgId, instId, admissionId);
      if (!['SUBMITTED', 'UNDER_REVIEW'].includes(admission.status)) throw new AppError(422, 'INVALID_STATUS', 'Only submitted or under-review admissions can be returned', { status: admission.status });
      await tx
        .updateTable('admissions')
        .set({ status: 'RETURNED', reviewed_by: user.id, reviewed_at: sql<Date>`UTC_TIMESTAMP()`, review_remarks: body.remarks })
        .where('id', '=', admissionId)
        .execute();
      await addAdmissionHistory(tx, { orgId, instId, admissionId, from: admission.status, to: 'RETURNED', remarks: body.remarks, changedBy: user.id });
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'ADMISSION_RETURNED', entityType: 'admission', entityId: admissionId, oldData: { status: admission.status }, newData: { status: 'RETURNED', remarks: body.remarks } });
    });
    return { ok: true, status: 'RETURNED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/admissions/:admissionId/cancel', async (request) => {
    const { orgId, instId, admissionId } = admissionParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.approve');
    const body = rejectBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const admission = await lockAdmission(tx, orgId, instId, admissionId);
      if (['REJECTED', 'CANCELLED'].includes(admission.status)) {
        throw new AppError(422, 'INVALID_STATUS', 'This admission is already closed', { status: admission.status });
      }
      const enrollment = await tx.selectFrom('enrollments').select('id').where('institute_id', '=', instId).where('admission_id', '=', admissionId).executeTakeFirst();
      if (enrollment) throw new AppError(422, 'ADMISSION_ENROLLED', 'The trainee is enrolled; withdraw the enrollment instead');
      await tx
        .updateTable('admissions')
        .set({ status: 'CANCELLED', reviewed_by: user.id, reviewed_at: sql<Date>`UTC_TIMESTAMP()`, review_remarks: body.reason })
        .where('id', '=', admissionId)
        .execute();
      await addAdmissionHistory(tx, { orgId, instId, admissionId, from: admission.status, to: 'CANCELLED', remarks: body.reason, changedBy: user.id });
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'ADMISSION_CANCELLED', entityType: 'admission', entityId: admissionId, oldData: { status: admission.status }, newData: { status: 'CANCELLED', reason: body.reason } });
    });
    return { ok: true, status: 'CANCELLED' };
  });

  // ================= Enrollments =================
  async function createEnrollmentFromAdmission(
    tx: Tx,
    input: {
      orgId: number; instId: number; admission: Selectable<Admissions>;
      userId: number; courseYear: number; transferredFrom?: Selectable<Enrollments>;
    },
  ): Promise<{ enrollmentId: number; feeAccountId: number | null }> {
    const batch = await getBatchContext(tx, input.orgId, input.instId, Number(input.admission.batch_id));
    // The PRN is permanent, so a transferred trainee who has one goes on as an active trainee.
    const from = input.transferredFrom;
    const active = from?.prn ? { status: 'ACTIVE' as const, prn: from.prn, confirmed_at: from.confirmed_at, confirmed_by: from.confirmed_by } : { status: 'PROVISIONAL' as const };
    const enrollmentId = insertedId(
      await tx
        .insertInto('enrollments')
        .values({
          organization_id: input.orgId,
          institute_id: input.instId,
          admission_id: input.admission.id,
          student_id: input.admission.student_id,
          batch_id: input.admission.batch_id,
          current_course_year: input.courseYear,
          ...active,
          enrolled_at: sql<Date>`UTC_TIMESTAMP()`,
          transferred_from_enrollment_id: from?.id ?? null,
          created_by: input.userId,
        })
        .executeTakeFirstOrThrow(),
    );
    await addEnrollmentHistory(tx, {
      orgId: input.orgId, instId: input.instId, enrollmentId,
      from: null, to: active.status, courseYear: input.courseYear, changedBy: input.userId,
    });
    const batchCourseYear = await tx
      .selectFrom('batch_course_years')
      .select('id')
      .where('institute_id', '=', input.instId)
      .where('batch_id', '=', batch.batchId)
      .where('course_year', '=', input.courseYear)
      .executeTakeFirst();
    const account = await openFeeAccount(tx, {
      orgId: input.orgId,
      instId: input.instId,
      enrollmentId,
      batchId: batch.batchId,
      batchCourseYearId: batchCourseYear ? Number(batchCourseYear.id) : null,
      academicSessionId: batch.sessionId,
      admissionDate: input.admission.admission_date ?? indianDate(),
      tradeId: batch.tradeId,
      categoryId: input.admission.seat_category_id === null ? null : Number(input.admission.seat_category_id),
      courseYear: input.courseYear,
      createdBy: input.userId,
    });
    return { enrollmentId, feeAccountId: account?.accountId ?? null };
  }

  /** Plan limit on trainees under training, checked under a lock so two enrollments cannot both pass. */
  async function assertStudentLimit(tx: Tx, orgId: number): Promise<void> {
    const sub = await tx.selectFrom('subscriptions').select('max_students').where('live_org_id', '=', orgId).forUpdate().executeTakeFirst();
    if (!sub || sub.max_students === null) return;
    const { n } = await tx
      .selectFrom('enrollments')
      .select(({ fn }) => fn.countAll<number>().as('n'))
      .where('organization_id', '=', orgId)
      .where('live_student_id', 'is not', null)
      .executeTakeFirstOrThrow();
    if (Number(n) >= sub.max_students) {
      throw new AppError(403, 'PLAN_LIMIT', `Your plan allows ${sub.max_students} trainees under training`, { max_students: sub.max_students });
    }
  }

  app.get('/orgs/:orgId/institutes/:instId/enrollments', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'admission.view');
    const query = z.object({ status: z.string().max(20).optional(), batch_id: id.optional() }).parse(request.query);
    let q = app.db
      .selectFrom('enrollments as e')
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'e.organization_id'))
      .innerJoin('admissions as a', (j) => j.onRef('a.id', '=', 'e.admission_id').onRef('a.institute_id', '=', 'e.institute_id'))
      .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'e.batch_id').onRef('b.institute_id', '=', 'e.institute_id'))
      .innerJoin('trade_units as u', 'u.id', 'b.trade_unit_id')
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .leftJoin('student_fee_accounts as fa', (j) => j.onRef('fa.enrollment_id', '=', 'e.id').onRef('fa.institute_id', '=', 'e.institute_id'))
      .select([
        'e.id', 'e.institute_id', 'e.admission_id', 'e.student_id', 'e.batch_id', 'e.current_course_year', 'e.prn',
        'e.status', 'e.enrolled_at', 'e.confirmed_at', 'e.ended_at', 'e.ended_reason', 'e.seat_released',
        'e.transferred_from_enrollment_id', 'e.aitt_registration_expires_on',
        's.student_code', 's.full_name as student_name', 's.mobile', 'b.batch_code', 't.name as trade_name', 'a.application_number',
        'fa.id as fee_account_id',
      ])
      .where('e.organization_id', '=', orgId)
      .where('e.institute_id', '=', instId)
      .orderBy('e.enrolled_at', 'desc');
    if (query.status) q = q.where('e.status', '=', query.status as never);
    if (query.batch_id) q = q.where('e.batch_id', '=', query.batch_id);
    return { enrollments: await q.execute() };
  });

  app.post('/orgs/:orgId/institutes/:instId/enrollments', async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.manage');
    const body = enrollBody.parse(request.body);
    const created = await inTransaction(app.db, async (tx) => {
      const admission = await tx
        .selectFrom('admissions')
        .selectAll()
        .where('id', '=', body.admission_id)
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .forUpdate()
        .executeTakeFirst();
      if (!admission) throw notFound('Admission');
      if (admission.status !== 'APPROVED') {
        throw new AppError(422, 'ADMISSION_NOT_APPROVED', 'Enrollment can be created only from an approved admission', { status: admission.status });
      }
      const existing = await tx
        .selectFrom('enrollments')
        .select('id')
        .where('institute_id', '=', instId)
        .where('admission_id', '=', admission.id)
        .executeTakeFirst();
      if (existing) throw new AppError(409, 'DUPLICATE', 'An enrollment already exists for this admission', { key: 'uq_enrollment_admission' });
      const batch = await getBatchContext(tx, orgId, instId, Number(admission.batch_id));
      if (admission.admission_date !== null && admission.admission_date > batch.admissionEndDate) {
        throw new AppError(422, 'TRANSFER_NEEDED', 'This admission is dated after the closing date; it can be used only for the transfer of a trainee');
      }
      await assertStudentLimit(tx, orgId);
      const result = await createEnrollmentFromAdmission(tx, {
        orgId, instId, admission, userId: user.id, courseYear: body.current_course_year ?? 1,
      });
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'ENROLLMENT_CREATED', entityType: 'enrollment', entityId: result.enrollmentId,
        newData: { admission_id: admission.id, student_id: admission.student_id, current_course_year: body.current_course_year ?? 1, fee_account_id: result.feeAccountId },
      });
      return result;
    });
    return reply.status(201).send({
      enrollmentId: created.enrollmentId,
      feeAccountId: created.feeAccountId,
      ...(created.feeAccountId === null ? { warning: 'No active fee structure matched; the fee account was not opened' } : {}),
    });
  });

  app.get('/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId', async (request) => {
    const { orgId, instId, enrollmentId } = enrollmentParams.parse(request.params);
    await authorize(request, orgId, instId, 'admission.view');
    const enrollment = await app.db
      .selectFrom('enrollments as e')
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'e.organization_id'))
      .innerJoin('admissions as a', (j) => j.onRef('a.id', '=', 'e.admission_id').onRef('a.institute_id', '=', 'e.institute_id'))
      .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'e.batch_id').onRef('b.institute_id', '=', 'e.institute_id'))
      .selectAll('e')
      .select(['s.student_code', 's.full_name as student_name', 's.father_name', 's.mobile', 's.aadhaar_last4', 'a.application_number', 'a.admission_date', 'b.batch_code'])
      .where('e.id', '=', enrollmentId)
      .where('e.organization_id', '=', orgId)
      .where('e.institute_id', '=', instId)
      .executeTakeFirst();
    if (!enrollment) throw notFound('Enrollment');
    const history = await app.db.selectFrom('enrollment_status_history').selectAll().where('enrollment_id', '=', enrollmentId).orderBy('changed_at', 'desc').orderBy('id', 'desc').execute();
    const verifications = await app.db.selectFrom('trainee_verifications').selectAll().where('enrollment_id', '=', enrollmentId).orderBy('attempt_no', 'desc').execute();
    const account = await app.db.selectFrom('student_fee_accounts').selectAll().where('institute_id', '=', instId).where('enrollment_id', '=', enrollmentId).executeTakeFirst();
    return { enrollment, statusHistory: history, verifications, feeAccount: account ?? null };
  });

  app.post('/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId/verification', async (request, reply) => {
    const { orgId, instId, enrollmentId } = enrollmentParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.manage');
    const body = verificationBody.parse(request.body);
    const status = body.status ?? 'VERIFIED';
    if (body.method === 'NON_AADHAAR' && (!body.nodal_iti_mis_code || !body.non_aadhaar_reason)) {
      throw new AppError(422, 'NODAL_ITI_REQUIRED', 'Non-Aadhaar verification needs the Nodal ITI MIS code and a reason', { constraint: 'chk_tv_nodal' });
    }
    if (body.method !== 'NON_AADHAAR' && !['PENDING', 'CANCELLED'].includes(status) && !body.consent_collected_at) {
      throw new AppError(422, 'CONSENT_REQUIRED', 'Collect the consent form before Aadhaar / APAAR verification', { constraint: 'chk_tv_consent' });
    }
    if (status === 'VERIFIED' && !body.prn_issued) {
      throw new AppError(422, 'PRN_REQUIRED', 'A verified trainee needs the issued PRN', { constraint: 'chk_tv_verified' });
    }
    const verificationId = await inTransaction(app.db, async (tx) => {
      const enrollment = await tx
        .selectFrom('enrollments')
        .selectAll()
        .where('id', '=', enrollmentId)
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .forUpdate()
        .executeTakeFirst();
      if (!enrollment) throw notFound('Enrollment');
      const maxAttempt = await tx
        .selectFrom('trainee_verifications')
        .select(({ fn }) => fn.max<number>('attempt_no').as('n'))
        .where('institute_id', '=', instId)
        .where('enrollment_id', '=', enrollmentId)
        .executeTakeFirst();
      const attemptNo = Number(maxAttempt?.n ?? 0) + 1;
      const newId = insertedId(
        await tx
          .insertInto('trainee_verifications')
          .values({
            organization_id: orgId,
            institute_id: instId,
            enrollment_id: enrollmentId,
            attempt_no: attemptNo,
            method: body.method,
            nodal_iti_mis_code: body.nodal_iti_mis_code ?? null,
            non_aadhaar_reason: body.non_aadhaar_reason ?? null,
            consent_collected_at: toDateTime(body.consent_collected_at),
            consent_file_id: body.consent_file_id ?? null,
            status,
            prn_issued: body.prn_issued ?? null,
            failure_reason: body.failure_reason ?? null,
            initiated_by: user.id,
            initiated_at: new Date(),
            completed_at: status === 'VERIFIED' || status === 'FAILED' ? new Date() : null,
          })
          .executeTakeFirstOrThrow(),
      );
      if (status === 'VERIFIED') {
        if (enrollment.status === 'ACTIVE' && enrollment.prn) {
          throw new AppError(422, 'ALREADY_ACTIVE', 'This enrollment is already active with a PRN');
        }
        if (!['PROVISIONAL', 'DEACTIVATED'].includes(enrollment.status)) {
          throw new AppError(422, 'INVALID_STATUS', 'Only provisional or deactivated enrollments can be activated', { status: enrollment.status });
        }
        await tx
          .updateTable('enrollments')
          .set({
            status: 'ACTIVE',
            prn: body.prn_issued!,
            confirmed_at: sql<Date>`UTC_TIMESTAMP()`,
            confirmed_by: user.id,
            ended_at: null,
            ended_by: null,
            ended_reason: null,
          })
          .where('id', '=', enrollmentId)
          .execute();
        await addEnrollmentHistory(tx, {
          orgId, instId, enrollmentId, from: enrollment.status, to: 'ACTIVE', courseYear: Number(enrollment.current_course_year),
          reason: `PRN ${body.prn_issued} recorded`, changedBy: user.id,
        });
      }
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: status === 'VERIFIED' ? 'TRAINEE_VERIFIED' : 'TRAINEE_VERIFICATION_RECORDED',
        entityType: 'trainee_verification', entityId: newId,
        newData: { ...body, attempt_no: attemptNo, status },
      });
      return newId;
    });
    return reply.status(201).send({ verificationId });
  });

  app.post('/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId/withdraw', async (request) => {
    const { orgId, instId, enrollmentId } = enrollmentParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.manage');
    const body = withdrawBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const enrollment = await tx
        .selectFrom('enrollments')
        .selectAll()
        .where('id', '=', enrollmentId)
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .forUpdate()
        .executeTakeFirst();
      if (!enrollment) throw notFound('Enrollment');
      // A trainee deactivated at the PRN cut-off still holds the seat until withdrawn.
      if (!['PROVISIONAL', 'ACTIVE', 'DEACTIVATED'].includes(enrollment.status)) {
        throw new AppError(422, 'INVALID_STATUS', 'Only provisional, active or deactivated enrollments can be withdrawn', { status: enrollment.status });
      }
      // DGT lets a seat be filled again only while the trainee who left has no PRN (letter published 13.10.2026).
      if (enrollment.prn !== null && body.release_seat) {
        throw new AppError(422, 'SEAT_HELD_BY_PRN', 'A PRN was issued to this trainee, so the seat cannot be given to someone else');
      }
      const release = body.release_seat ?? enrollment.prn === null;
      await tx
        .updateTable('enrollments')
        .set({
          status: 'WITHDRAWN',
          // Training of a deactivated trainee ended at the cut-off; the refund rule uses that date.
          ended_at: enrollment.ended_at ?? sql<Date>`UTC_TIMESTAMP()`,
          ended_by: user.id,
          ended_reason: body.reason,
          seat_released: release ? 1 : 0,
        })
        .where('id', '=', enrollmentId)
        .execute();
      await tx
        .updateTable('student_fee_accounts')
        .set({ account_status: 'CLOSED' })
        .where('institute_id', '=', instId)
        .where('enrollment_id', '=', enrollmentId)
        .execute();
      await addEnrollmentHistory(tx, {
        orgId, instId, enrollmentId, from: enrollment.status, to: 'WITHDRAWN', courseYear: Number(enrollment.current_course_year),
        reason: body.reason, changedBy: user.id,
      });
      if (release) {
        const admission = await tx.selectFrom('admissions').select(['id', 'status']).where('id', '=', enrollment.admission_id).where('institute_id', '=', instId).forUpdate().executeTakeFirst();
        if (admission && admission.status === 'APPROVED') {
          await tx.updateTable('admissions').set({ status: 'CANCELLED' }).where('id', '=', admission.id).execute();
          await addAdmissionHistory(tx, { orgId, instId, admissionId: Number(admission.id), from: admission.status, to: 'CANCELLED', remarks: body.reason, changedBy: user.id });
        }
      }
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'ENROLLMENT_WITHDRAWN', entityType: 'enrollment', entityId: enrollmentId,
        oldData: { status: enrollment.status }, newData: { status: 'WITHDRAWN', reason: body.reason, seat_released: release },
      });
    });
    return { ok: true, status: 'WITHDRAWN' };
  });

  /** The training of these trainees is over. The exam is separate: they can still sit it afterwards. */
  app.post('/orgs/:orgId/institutes/:instId/enrollments/complete', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.approve');
    const body = completeBody.parse(request.body);
    const ids = [...new Set(body.enrollment_ids)];
    await inTransaction(app.db, async (tx) => {
      const rows = await tx.selectFrom('enrollments').select(['id', 'batch_id', 'status', 'current_course_year']).where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', 'in', ids).orderBy('id').forUpdate().execute();
      if (rows.length !== ids.length) throw notFound('Enrollment');
      const ends = new Map<number, { courseYears: number; end: string | null }>();
      for (const row of rows) {
        const [enrollmentId, batchId, at] = [Number(row.id), Number(row.batch_id), { enrollment_id: Number(row.id) }];
        if (row.status !== 'ACTIVE') throw new AppError(422, 'INVALID_STATUS', 'Only active trainees can complete the training', { ...at, status: row.status });
        if (!ends.has(batchId)) {
          const courseYears = Number((await batchTrade(tx, instId, batchId)).courseYears);
          ends.set(batchId, { courseYears, end: await trainingEnd(tx, instId, batchId, courseYears) });
        }
        const { courseYears, end } = ends.get(batchId)!;
        if (end === null || end >= indianDate() || Number(row.current_course_year) !== courseYears) {
          throw new AppError(422, 'TRAINING_NOT_ENDED', 'The last course year of this trainee is not over yet', { ...at, training_ends_on: end });
        }
        await tx.updateTable('enrollments').set({
          status: 'COMPLETED', ended_at: sql<Date>`UTC_TIMESTAMP()`, ended_by: user.id, ended_reason: 'Training completed',
          ...(config.AITT_REGISTRATION_MONTHS ? { aitt_registration_expires_on: addMonths(end, config.AITT_REGISTRATION_MONTHS) } : {}),
        }).where('id', '=', enrollmentId).execute();
        await addEnrollmentHistory(tx, { orgId, instId, enrollmentId, from: row.status, to: 'COMPLETED', courseYear: courseYears, reason: 'Training completed', changedBy: user.id });
      }
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'ENROLLMENTS_COMPLETED', entityType: 'enrollment', entityId: ids[0]!, newData: { enrollment_ids: ids } });
    });
    return { ok: true, completed: ids.length };
  });

  app.post('/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId/transfer', async (request) => {
    const { orgId, instId, enrollmentId } = enrollmentParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'admission.manage');
    const body = transferBody.parse(request.body);
    const result = await inTransaction(app.db, async (tx) => {
      const source = await tx
        .selectFrom('enrollments')
        .selectAll()
        .where('id', '=', enrollmentId)
        .where('organization_id', '=', orgId)
        .where('institute_id', '=', instId)
        .forUpdate()
        .executeTakeFirst();
      if (!source) throw notFound('Enrollment');
      if (!['PROVISIONAL', 'ACTIVE'].includes(source.status)) {
        throw new AppError(422, 'INVALID_STATUS', 'Only provisional or active enrollments can be transferred', { status: source.status });
      }
      const target = await tx
        .selectFrom('admissions')
        .selectAll()
        .where('id', '=', body.to_admission_id)
        .where('organization_id', '=', orgId)
        .executeTakeFirst();
      if (!target) throw new AppError(422, 'UNKNOWN_ADMISSION', 'Target admission not found');
      if (Number(target.student_id) !== Number(source.student_id)) {
        throw new AppError(422, 'STUDENT_MISMATCH', 'Target admission belongs to a different student');
      }
      if (target.status !== 'APPROVED') {
        throw new AppError(422, 'ADMISSION_NOT_APPROVED', 'Transfer needs an approved admission in the receiving institute', { status: target.status });
      }
      if (Number(target.institute_id) === instId) {
        throw new AppError(422, 'SAME_INSTITUTE', 'Transfer must be to another institute');
      }
      // The caller also needs admission.manage in the receiving institute.
      await authorize(request, orgId, Number(target.institute_id), 'admission.manage');
      const targetEnrollment = await tx
        .selectFrom('enrollments')
        .select('id')
        .where('institute_id', '=', target.institute_id)
        .where('admission_id', '=', target.id)
        .executeTakeFirst();
      if (targetEnrollment) throw new AppError(409, 'DUPLICATE', 'The target admission already has an enrollment', { key: 'uq_enrollment_admission' });
      await assertTransfer(tx, config, instId, enrollmentId, body.exception_order_reference ?? null);

      await tx
        .updateTable('enrollments')
        .set({
          status: 'TRANSFERRED_OUT',
          ended_at: sql<Date>`UTC_TIMESTAMP()`,
          ended_by: user.id,
          ended_reason: `Transferred to admission ${target.id}`,
          seat_released: 1,
        })
        .where('id', '=', enrollmentId)
        .execute();
      await addEnrollmentHistory(tx, {
        orgId, instId, enrollmentId, from: source.status, to: 'TRANSFERRED_OUT', courseYear: Number(source.current_course_year),
        reason: `Transferred to admission ${target.id}`, changedBy: user.id,
      });
      await tx.updateTable('student_fee_accounts').set({ account_status: 'CLOSED' }).where('institute_id', '=', instId).where('enrollment_id', '=', enrollmentId).execute();
      const sourceAdmission = await tx.selectFrom('admissions').select(['id', 'status']).where('id', '=', source.admission_id).where('institute_id', '=', instId).forUpdate().executeTakeFirst();
      if (sourceAdmission && sourceAdmission.status === 'APPROVED') {
        await tx.updateTable('admissions').set({ status: 'CANCELLED' }).where('id', '=', sourceAdmission.id).execute();
        await addAdmissionHistory(tx, { orgId, instId, admissionId: Number(sourceAdmission.id), from: sourceAdmission.status, to: 'CANCELLED', remarks: 'Student transferred out', changedBy: user.id });
      }

      // The receiving institute now keeps the trainee's record and documents.
      await tx.updateTable('students').set({ home_institute_id: target.institute_id }).where('organization_id', '=', orgId).where('id', '=', source.student_id).execute();
      const created = await createEnrollmentFromAdmission(tx, {
        orgId,
        instId: Number(target.institute_id),
        admission: target,
        userId: user.id,
        courseYear: Number(source.current_course_year),
        transferredFrom: source,
      });
      await audit(tx, request, {
        organizationId: orgId, instituteId: instId, action: 'ENROLLMENT_TRANSFERRED_OUT', entityType: 'enrollment', entityId: enrollmentId,
        oldData: { status: source.status }, newData: { status: 'TRANSFERRED_OUT', to_enrollment_id: created.enrollmentId, to_institute_id: target.institute_id, exception_order_reference: body.exception_order_reference ?? null },
      });
      await audit(tx, request, {
        organizationId: orgId, instituteId: Number(target.institute_id), action: 'ENROLLMENT_TRANSFERRED_IN', entityType: 'enrollment', entityId: created.enrollmentId,
        newData: { status: source.prn ? 'ACTIVE' : 'PROVISIONAL', from_enrollment_id: enrollmentId, admission_id: target.id },
      });
      return created;
    });
    return { ok: true, status: 'TRANSFERRED_OUT', ...result };
  });
}
