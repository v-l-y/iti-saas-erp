import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import { indianDate } from '../dates.js';
import { inTransaction, insertedId, type Database, type Tx } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { loadStudent } from './admissions.js';
import { id } from './params.js';

const twoDecimals = (max: number) => z.number().min(0).max(max).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'At most 2 decimal places');

/** One examination a trainee passed before admission, as printed on its marksheet. */
export const qualificationBody = z.object({
  level: z.enum(['8TH', '10TH', '12TH', 'ITI', 'DIPLOMA', 'GRADUATE', 'OTHER']),
  board_university: z.string().trim().min(2).max(200),
  institution_name: z.string().trim().max(200).nullish(),
  passing_year: z.number().int().min(1950).max(2100),
  roll_number: z.string().trim().max(50).nullish(),
  result_type: z.enum(['MARKS', 'CGPA', 'GRADE']),
  marks_obtained: twoDecimals(99_999).nullish(),
  max_marks: twoDecimals(99_999).nullish(),
  cgpa: twoDecimals(10).nullish(),
  grade: z.string().trim().min(1).max(10).nullish(),
  /** Only for CGPA and grade, when the marksheet states it; worked out for marks. */
  percentage: twoDecimals(100).nullish(),
  /** A document already uploaded for this trainee. */
  certificate_file_id: id.nullish(),
}).strict();

const studentParams = z.object({ orgId: id, studentId: id });
const rowParams = studentParams.extend({ qualificationId: id });

/** The result in the columns of its own type; the others stay empty, so two results never contradict each other. */
function resultColumns(body: z.infer<typeof qualificationBody>) {
  if (body.result_type === 'MARKS') {
    if (body.marks_obtained == null || !body.max_marks) throw new AppError(422, 'QUALIFICATION_RESULT_REQUIRED', 'Enter the result as it is on the marksheet');
    if (body.marks_obtained > body.max_marks) throw new AppError(422, 'MARKS_ABOVE_MAX', 'The marks are more than the maximum of the subject', { max_marks: body.max_marks });
    const percentage = Math.floor((Math.round(body.marks_obtained * 100) * 10_000) / Math.round(body.max_marks * 100)) / 100;
    return { marks_obtained: String(body.marks_obtained), max_marks: String(body.max_marks), cgpa: null, grade: null, percentage: String(percentage) };
  }
  const value = body.result_type === 'CGPA' ? body.cgpa : body.grade;
  if (value == null) throw new AppError(422, 'QUALIFICATION_RESULT_REQUIRED', 'Enter the result as it is on the marksheet');
  return {
    marks_obtained: null, max_marks: null,
    cgpa: body.result_type === 'CGPA' ? String(value) : null, grade: body.result_type === 'GRADE' ? String(value) : null,
    percentage: body.percentage == null ? null : String(body.percentage),
  };
}

async function toRow(db: Database | Tx, orgId: number, student: { id: number | bigint; date_of_birth: string }, body: z.infer<typeof qualificationBody>) {
  if (body.passing_year > Number(indianDate().slice(0, 4)) || body.passing_year <= Number(student.date_of_birth.slice(0, 4))) {
    throw new AppError(422, 'PASSING_YEAR_INVALID', 'The passing year must be after the year of birth and not in the future');
  }
  if (body.certificate_file_id != null) {
    const own = await db.selectFrom('student_documents').select('id').where('organization_id', '=', orgId).where('student_id', '=', Number(student.id)).where('file_id', '=', body.certificate_file_id).executeTakeFirst();
    if (!own) throw new AppError(422, 'UNKNOWN_DOCUMENT', 'Choose a document of this trainee');
  }
  return {
    level: body.level, board_university: body.board_university, institution_name: body.institution_name || null, passing_year: body.passing_year,
    roll_number: body.roll_number || null, result_type: body.result_type, certificate_file_id: body.certificate_file_id ?? null, ...resultColumns(body),
  };
}

export function registerQualificationRoutes(app: FastifyInstance): void {
  async function access(request: Parameters<typeof authorize>[0], orgId: number, studentId: number) {
    const student = await loadStudent(app.db, orgId, studentId);
    const instituteId = Number(student.home_institute_id);
    const { user } = await authorize(request, orgId, instituteId, 'admission.manage');
    return { student, user, scope: { organizationId: orgId, instituteId, entityType: 'student_qualification' } };
  }
  async function lockRow(tx: Tx, orgId: number, studentId: number, qualificationId: number) {
    const row = await tx.selectFrom('student_qualifications').selectAll().where('id', '=', qualificationId).where('organization_id', '=', orgId).where('student_id', '=', studentId).forUpdate().executeTakeFirst();
    if (!row) throw notFound('Qualification');
    return row;
  }

  app.post('/orgs/:orgId/students/:studentId/qualifications', async (request, reply) => {
    const { orgId, studentId } = studentParams.parse(request.params);
    const { student, scope } = await access(request, orgId, studentId);
    const row = await toRow(app.db, orgId, student, qualificationBody.parse(request.body));
    const qualificationId = await inTransaction(app.db, async (tx) => {
      const newId = insertedId(await tx.insertInto('student_qualifications').values({ organization_id: orgId, student_id: studentId, ...row }).executeTakeFirstOrThrow());
      await audit(tx, request, { ...scope, action: 'QUALIFICATION_ADDED', entityId: newId, newData: row });
      return newId;
    });
    return reply.status(201).send({ qualificationId });
  });

  /** Replaces the entry. What was checked against the marksheet has changed, so it has to be checked again. */
  app.put('/orgs/:orgId/students/:studentId/qualifications/:qualificationId', async (request) => {
    const { orgId, studentId, qualificationId } = rowParams.parse(request.params);
    const { student, scope } = await access(request, orgId, studentId);
    const row = await toRow(app.db, orgId, student, qualificationBody.parse(request.body));
    await inTransaction(app.db, async (tx) => {
      const before = await lockRow(tx, orgId, studentId, qualificationId);
      await tx.updateTable('student_qualifications').set({ ...row, verified_by: null, verified_at: null }).where('id', '=', qualificationId).execute();
      await audit(tx, request, { ...scope, action: 'QUALIFICATION_UPDATED', entityId: qualificationId, oldData: before, newData: row });
    });
    return { ok: true };
  });

  app.post('/orgs/:orgId/students/:studentId/qualifications/:qualificationId/verify', async (request) => {
    const { orgId, studentId, qualificationId } = rowParams.parse(request.params);
    const { user, scope } = await access(request, orgId, studentId);
    await inTransaction(app.db, async (tx) => {
      const before = await lockRow(tx, orgId, studentId, qualificationId);
      if (before.verified_at) return;
      await tx.updateTable('student_qualifications').set({ verified_by: user.id, verified_at: sql<Date>`UTC_TIMESTAMP()` }).where('id', '=', qualificationId).execute();
      await audit(tx, request, { ...scope, action: 'QUALIFICATION_VERIFIED', entityId: qualificationId });
    });
    return { ok: true };
  });

  app.delete('/orgs/:orgId/students/:studentId/qualifications/:qualificationId', async (request, reply) => {
    const { orgId, studentId, qualificationId } = rowParams.parse(request.params);
    const { scope } = await access(request, orgId, studentId);
    await inTransaction(app.db, async (tx) => {
      const before = await lockRow(tx, orgId, studentId, qualificationId);
      await tx.deleteFrom('student_qualifications').where('id', '=', qualificationId).execute();
      await audit(tx, request, { ...scope, action: 'QUALIFICATION_REMOVED', entityId: qualificationId, oldData: before });
    });
    return reply.status(204).send();
  });
}
