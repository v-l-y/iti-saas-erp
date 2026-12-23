import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import type { Config } from '../config.js';
import { indianDate } from '../dates.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { courseYearTrainees, loadCourseYear } from '../services/course-years.js';
import { signedFileUrl, storeUpload, uploadBodyLimit } from '../services/files.js';
import { attemptsOf, batchTrade, promotedWithBack, standingOf, trainingChains, type SavedAttempt } from '../services/results.js';
import { docPrefix, nextDocumentNumber } from '../services/sequences.js';
import { getInstitute } from './fees-shared.js';
import { id, instParams, isoDate } from './params.js';

/** Made by DGT or the SCVT and received by the ITI; the others are written by the ITI itself. */
const BOARD_TYPES = ['NTC', 'PROVISIONAL_NTC', 'MARKSHEET'] as const;
const OWN_TYPES = ['TC', 'CHARACTER', 'BONAFIDE', 'MIGRATION'] as const;
type CertificateType = (typeof BOARD_TYPES)[number] | (typeof OWN_TYPES)[number];
const isBoardType = (type: string) => (BOARD_TYPES as readonly string[]).includes(type);

const scan = z.object({ original_name: z.string().trim().min(1).max(255), content_base64: z.string().min(1) }).nullish();
const certificateNumber = z.string().trim().min(1).max(80);

export const certificateBody = z.object({
  enrollment_id: id,
  certificate_type: z.enum([...BOARD_TYPES, ...OWN_TYPES]),
  course_year: z.number().int().min(1).max(2).nullish(),
  certificate_number: certificateNumber.nullish(),
  issue_date: isoDate.nullish(),
  received_at: isoDate.nullish(),
  file: scan,
});
export const certificateReceiveBody = z.object({ certificate_number: certificateNumber, issue_date: isoDate, received_at: isoDate.nullish(), file: scan });
export const certificateHandOverBody = z.object({ handed_over_to: z.string().trim().min(2).max(150), handed_over_relation: z.string().trim().max(40).nullish(), handed_over_on: isoDate.nullish() });
export const certificateCancelBody = z.object({ reason: z.string().trim().min(2).max(255) });

const certificateParams = instParams.extend({ certificateId: id });

/** Why a marksheet of this course year cannot be made yet. A trainee who failed also gets a marksheet. */
function marksheetProblem(attempts: SavedAttempt[]): AppError | null {
  const last = attempts.filter((a) => a.declaredOn).at(-1);
  if (!last || last.result === 'WITHHELD') return new AppError(422, 'RESULT_NOT_DECLARED', 'The result is not declared yet');
  const pending = [...standingOf(attempts.filter((a) => a.declaredOn)).values()].filter((s) => s.result === 'PENDING');
  if (pending.length > 0) return new AppError(422, 'ITI_MARKS_MISSING', 'Enter the OJT or project marks first; without them there is no marksheet or certificate');
  return null;
}

/** NTC only after every course year is passed. Fee dues do not matter here (docs/modules/FEE.md). */
function ntcProblem(years: SavedAttempt[][]): AppError | null {
  for (const attempts of years) {
    const problem = marksheetProblem(attempts);
    if (problem) return problem;
    if (attempts.at(-1)!.result !== 'PASS') return new AppError(422, 'NOT_PASSED', 'The trainee has not passed every course year');
  }
  return null;
}

/** The authority named on the certificate; a missing one is added on first use. */
async function issuingAuthority(tx: Tx, type: CertificateType, affiliation: 'NCVT' | 'SCVT', state: { id: number; code: string; name: string }): Promise<number> {
  const row = !isBoardType(type) ? { code: 'INSTITUTE', name: 'Issued by the institute', authority_type: 'INSTITUTE' as const, state_id: null }
    : affiliation === 'NCVT' ? { code: 'DGT', name: 'Directorate General of Training (NCVET / NCVT)', authority_type: 'NCVT' as const, state_id: null }
      : { code: `SCVT-${state.code}`, name: `State Council for Vocational Training, ${state.name}`, authority_type: 'SCVT' as const, state_id: state.id };
  await tx.insertInto('certificate_issuing_authorities').ignore().values(row).execute();
  return Number((await tx.selectFrom('certificate_issuing_authorities').select('id').where('code', '=', row.code).executeTakeFirstOrThrow()).id);
}

function assertDates(issued: string | null, received: string | null): void {
  if ([issued, received].some((d) => d !== null && d > indianDate())) throw new AppError(422, 'CERTIFICATE_DATE_INVALID', 'The dates of a certificate cannot be in the future');
  if (issued && received && received < issued) throw new AppError(422, 'CERTIFICATE_DATE_INVALID', 'A certificate cannot be received before it is issued');
}

export function registerCertificateRoutes(app: FastifyInstance, config: Config): void {
  const yearsOf = async (db: Database | Tx, chains: Map<number, number[]>, courseYears: number) => Promise.all(Array.from({ length: courseYears }, (_, i) => attemptsOf(db, chains, i + 1)));

  app.get('/orgs/:orgId/institutes/:instId/exams/certificates', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.view');
    const { course_year_id } = z.object({ course_year_id: id }).parse(request.query);
    const year = await loadCourseYear(app.db, orgId, instId, course_year_id);
    const trade = await batchTrade(app.db, instId, year.batchId);
    const courseYears = Number(trade.courseYears);
    const trainees = await courseYearTrainees(app.db, instId, year);
    const chains = await trainingChains(app.db, orgId, trainees.map((t) => t.enrollment_id), Number(trade.tradeId));
    const years = await yearsOf(app.db, chains, courseYears);
    const certificates = trainees.length === 0 ? [] : await app.db
      .selectFrom('student_certificates as c')
      .innerJoin('certificate_issuing_authorities as a', 'a.id', 'c.issuing_authority_id')
      .select(['c.id', 'c.enrollment_id', 'c.certificate_type', 'c.course_year', 'c.certificate_number', 'c.issue_date', 'c.status', 'c.received_at', 'c.handed_over_to', 'c.handed_over_relation', 'c.handed_over_at', 'c.file_id', 'c.cancel_reason', 'a.name as authority_name'])
      .where('c.organization_id', '=', orgId)
      .where('c.institute_id', '=', instId)
      .where('c.enrollment_id', 'in', trainees.map((t) => t.enrollment_id))
      .orderBy('c.id')
      .execute();
    return {
      course_years: courseYears,
      trainees: trainees.map((t) => {
        const own = years.map((y) => y.get(t.enrollment_id)!);
        return {
          enrollment_id: t.enrollment_id, student_code: t.student_code, student_name: t.student_name, father_name: t.father_name, prn: t.prn, enrollment_status: t.status,
          years: own.map((attempts, i) => ({ course_year: i + 1, result: attempts.at(-1)?.result ?? null, promoted_with_back: promotedWithBack(attempts.at(-1), i + 1, trade), percentage: attempts.at(-1)?.percentage ?? null, attempts: attempts.length, marksheet_problem: marksheetProblem(attempts)?.code ?? null })),
          ntc_problem: ntcProblem(own)?.code ?? null,
          certificates: certificates.filter((c) => Number(c.enrollment_id) === t.enrollment_id).map(({ enrollment_id: _, file_id, ...c }) => ({ ...c, has_file: file_id !== null })),
        };
      }),
    };
  });

  const saveFile = async (file: z.infer<typeof scan>, orgId: number) => (file ? storeUpload(config, `${orgId}/certificates`, file.original_name, file.content_base64) : null);
  const addFile = async (tx: Tx, orgId: number, instId: number, userId: number, file: Awaited<ReturnType<typeof saveFile>>) =>
    file ? insertedId(await tx.insertInto('files').values({ organization_id: orgId, institute_id: instId, ...file, uploaded_by: userId }).executeTakeFirstOrThrow()) : null;

  app.post('/orgs/:orgId/institutes/:instId/exams/certificates', { bodyLimit: uploadBodyLimit(config) }, async (request, reply) => {
    const { orgId, instId } = instParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'exam.manage');
    const body = certificateBody.parse(request.body);
    const board = isBoardType(body.certificate_type);
    const courseYear = body.certificate_type === 'MARKSHEET' ? body.course_year ?? null : null;
    if (board && Boolean(body.certificate_number) !== Boolean(body.issue_date)) throw new AppError(422, 'CERTIFICATE_NUMBER_AND_DATE', 'Enter both the number and the issue date of the certificate, or neither while it is awaited');
    const file = await saveFile(body.file, orgId);
    const created = await inTransaction(app.db, async (tx) => {
      const enrollment = await tx.selectFrom('enrollments').select(['id', 'batch_id', 'status', 'prn']).where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', body.enrollment_id).forUpdate().executeTakeFirst();
      if (!enrollment) throw new AppError(422, 'UNKNOWN_TRAINEE', 'This trainee is not in training at this institute');
      const trade = await batchTrade(tx, instId, Number(enrollment.batch_id));
      const courseYears = Number(trade.courseYears);
      if (board) {
        if (!['ACTIVE', 'COMPLETED'].includes(enrollment.status)) throw new AppError(422, 'INVALID_STATUS', 'Only a trainee in training or one who completed it gets a marksheet or trade certificate', { status: enrollment.status });
        if (body.certificate_type === 'MARKSHEET' && (courseYear === null || courseYear > courseYears)) throw new AppError(422, 'COURSE_YEAR_INVALID', 'Choose a course year of this trade for the marksheet');
        const years = await yearsOf(tx, await trainingChains(tx, orgId, [body.enrollment_id], Number(trade.tradeId)), courseYears);
        const own = years.map((y) => y.get(body.enrollment_id)!);
        const problem = courseYear !== null ? marksheetProblem(own[courseYear - 1]!) : ntcProblem(own);
        if (problem) throw problem;
      } else if (body.certificate_type === 'TC' && ['PROVISIONAL', 'ACTIVE'].includes(enrollment.status)) {
        throw new AppError(422, 'TRAINEE_NOT_LEFT', 'A transfer certificate is for a trainee who has left or completed the training');
      }
      // A bonafide certificate can be needed many times; every other paper exists once until it is cancelled.
      if (body.certificate_type !== 'BONAFIDE') {
        const existing = await tx.selectFrom('student_certificates').select('id').where('institute_id', '=', instId).where('enrollment_id', '=', body.enrollment_id).where('certificate_type', '=', body.certificate_type).where('status', '!=', 'CANCELLED').where('course_year', courseYear === null ? 'is' : '=', courseYear).executeTakeFirst();
        if (existing) throw new AppError(409, 'CERTIFICATE_ALREADY_RECORDED', 'This certificate is already recorded; cancel it before a new or duplicate copy', { certificate_id: Number(existing.id) });
      }
      const inst = await getInstitute(tx, orgId, instId);
      const state = await tx.selectFrom('states').select(['id', 'code', 'name']).where('id', '=', inst.state_id).executeTakeFirstOrThrow();
      const today = indianDate();
      const issueDate = body.issue_date ?? (board ? null : today);
      const receivedAt = board && issueDate ? body.received_at ?? today : null;
      assertDates(issueDate, receivedAt);
      const number = board ? body.certificate_number ?? null
        : await nextDocumentNumber(tx, { orgId, instId, docType: 'CERTIFICATE', prefix: docPrefix('CERT', inst.mis_code, issueDate!), date: issueDate! });
      const status = !board ? 'ISSUED' as const : number ? 'RECEIVED' as const : 'DRAFT' as const;
      const newId = insertedId(await tx.insertInto('student_certificates').values({
        organization_id: orgId, institute_id: instId, enrollment_id: body.enrollment_id, certificate_type: body.certificate_type, course_year: courseYear, certificate_number: number,
        issuing_authority_id: await issuingAuthority(tx, body.certificate_type, trade.affiliationBody, { id: Number(state.id), code: state.code, name: state.name }),
        issue_date: issueDate, received_at: receivedAt, status, file_id: await addFile(tx, orgId, instId, user.id, file), created_by: user.id,
      }).executeTakeFirstOrThrow());
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'CERTIFICATE_RECORDED', entityType: 'student_certificate', entityId: newId, newData: { ...body, file: undefined, certificate_number: number, status } });
      return { certificateId: newId, certificate_number: number, status };
    });
    return reply.status(201).send(created);
  });

  async function lockCertificate(tx: Tx, orgId: number, instId: number, certificateId: number) {
    const row = await tx.selectFrom('student_certificates').selectAll().where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', certificateId).forUpdate().executeTakeFirst();
    if (!row) throw notFound('Certificate');
    return row;
  }

  /** The awaited paper has come from DGT or the SCVT. */
  app.post('/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/receive', { bodyLimit: uploadBodyLimit(config) }, async (request) => {
    const { orgId, instId, certificateId } = certificateParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'exam.manage');
    const body = certificateReceiveBody.parse(request.body);
    const receivedAt = body.received_at ?? indianDate();
    assertDates(body.issue_date, receivedAt);
    const file = await saveFile(body.file, orgId);
    await inTransaction(app.db, async (tx) => {
      const row = await lockCertificate(tx, orgId, instId, certificateId);
      if (row.status !== 'DRAFT') throw new AppError(422, 'INVALID_STATUS', 'Only an awaited certificate can be received', { status: row.status });
      await tx.updateTable('student_certificates').set({ status: 'RECEIVED', certificate_number: body.certificate_number, issue_date: body.issue_date, received_at: receivedAt, ...(file ? { file_id: await addFile(tx, orgId, instId, user.id, file) } : {}) }).where('id', '=', certificateId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'CERTIFICATE_RECEIVED', entityType: 'student_certificate', entityId: certificateId, newData: { ...body, file: undefined, received_at: receivedAt } });
    });
    return { ok: true, status: 'RECEIVED' };
  });

  app.post('/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/hand-over', async (request) => {
    const { orgId, instId, certificateId } = certificateParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.manage');
    const body = certificateHandOverBody.parse(request.body);
    const date = body.handed_over_on ?? indianDate();
    await inTransaction(app.db, async (tx) => {
      const row = await lockCertificate(tx, orgId, instId, certificateId);
      if (!['RECEIVED', 'ISSUED'].includes(row.status)) throw new AppError(422, 'INVALID_STATUS', 'Only a received or issued certificate can be handed over', { status: row.status });
      if (date > indianDate() || date < (row.received_at ?? row.issue_date!)) throw new AppError(422, 'CERTIFICATE_DATE_INVALID', 'The hand-over date must be after the certificate came and not in the future');
      // Noon in India, so the stored UTC time falls on the same calendar day everywhere it is shown.
      await tx.updateTable('student_certificates').set({ status: 'HANDED_OVER', handed_over_to: body.handed_over_to, handed_over_relation: body.handed_over_relation || null, handed_over_at: new Date(`${date}T06:30:00Z`) }).where('id', '=', certificateId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'CERTIFICATE_HANDED_OVER', entityType: 'student_certificate', entityId: certificateId, oldData: { status: row.status }, newData: { ...body, handed_over_on: date } });
    });
    return { ok: true, status: 'HANDED_OVER' };
  });

  /** Lost, wrong or replaced by a duplicate: the row stays with its reason, and the same paper can be recorded again. */
  app.post('/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/cancel', async (request) => {
    const { orgId, instId, certificateId } = certificateParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.manage');
    const body = certificateCancelBody.parse(request.body);
    await inTransaction(app.db, async (tx) => {
      const row = await lockCertificate(tx, orgId, instId, certificateId);
      if (row.status === 'CANCELLED') throw new AppError(422, 'INVALID_STATUS', 'This certificate is already cancelled', { status: row.status });
      await tx.updateTable('student_certificates').set({ status: 'CANCELLED', cancel_reason: body.reason }).where('id', '=', certificateId).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: instId, action: 'CERTIFICATE_CANCELLED', entityType: 'student_certificate', entityId: certificateId, oldData: { status: row.status }, newData: body });
    });
    return { ok: true, status: 'CANCELLED' };
  });

  app.get('/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/file', async (request) => {
    const { orgId, instId, certificateId } = certificateParams.parse(request.params);
    await authorize(request, orgId, instId, 'exam.view');
    const row = await app.db.selectFrom('student_certificates').select('file_id').where('organization_id', '=', orgId).where('institute_id', '=', instId).where('id', '=', certificateId).executeTakeFirst();
    if (!row?.file_id) throw notFound('File');
    return signedFileUrl(Number(row.file_id), config);
  });
}
