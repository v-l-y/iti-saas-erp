import { unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import type { Config } from '../config.js';
import { inTransaction } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import { isInside } from '../services/files.js';
import { id } from './params.js';

export const eraseBody = z.object({ reason: z.string().trim().min(5).max(255) });

const studentParams = z.object({ orgId: id, studentId: id });

/** Records that hang on an enrollment, on an exam attempt and on a fee account. */
const BY_ENROLLMENT = [
  'enrollment_status_history', 'trainee_verifications', 'trainee_attendance', 'trainee_attendance_monthly', 'attendance_makeups',
  'formative_assessment_marks', 'exam_eligibility', 'exam_attempts', 'student_certificates', 'student_fee_accounts',
] as const;
const BY_FEE_ACCOUNT = ['student_fee_charges', 'fee_payments', 'fee_waivers', 'fee_refunds'] as const;

/** Requests of a trainee about their own data: a copy of everything, and erasure where no record must be kept. */
export function registerPrivacyRoutes(app: FastifyInstance, config: Config): void {
  app.get('/orgs/:orgId/students/:studentId/export', async (request) => {
    const { orgId, studentId } = studentParams.parse(request.params);
    await authorize(request, orgId, null, 'org.manage');
    const db = app.db;
    const student = await db.selectFrom('students').selectAll().where('organization_id', '=', orgId).where('id', '=', studentId).executeTakeFirst();
    if (!student) throw notFound('Student');
    const ids = (rows: { id: number }[]) => rows.map((r) => Number(r.id));
    const own = { organization_id: orgId, student_id: studentId };
    const [qualifications, documents, admissions, enrollments] = await Promise.all([
      db.selectFrom('student_qualifications').selectAll().where((eb) => eb.and(own)).execute(),
      db.selectFrom('student_documents as d').innerJoin('files as f', 'f.id', 'd.file_id').selectAll('d').select(['f.original_name', 'f.mime_type', 'f.size_bytes']).where('d.organization_id', '=', orgId).where('d.student_id', '=', studentId).execute(),
      db.selectFrom('admissions').selectAll().where((eb) => eb.and(own)).execute(),
      db.selectFrom('enrollments').selectAll().where((eb) => eb.and(own)).execute(),
    ]);
    const records: Record<string, unknown[]> = {};
    if (admissions.length > 0) records.admission_status_history = await db.selectFrom('admission_status_history').selectAll().where('organization_id', '=', orgId).where('admission_id', 'in', ids(admissions)).execute();
    if (enrollments.length > 0) {
      for (const table of BY_ENROLLMENT) {
        records[table] = await db.selectFrom(table).selectAll().where('organization_id', '=', orgId).where('enrollment_id', 'in', ids(enrollments)).execute();
      }
      const attempts = ids(records.exam_attempts as { id: number }[]);
      if (attempts.length > 0) records.exam_subject_results = await db.selectFrom('exam_subject_results').selectAll().where('organization_id', '=', orgId).where('exam_attempt_id', 'in', attempts).execute();
      const accounts = ids(records.student_fee_accounts as { id: number }[]);
      for (const table of accounts.length > 0 ? BY_FEE_ACCOUNT : []) {
        records[table] = await db.selectFrom(table).selectAll().where('organization_id', '=', orgId).where('student_fee_account_id', 'in', accounts).execute();
      }
    }
    await audit(db, request, { organizationId: orgId, instituteId: Number(student.home_institute_id), action: 'STUDENT_DATA_EXPORTED', entityType: 'student', entityId: studentId });
    return { exported_at: new Date().toISOString(), student, qualifications, documents, admissions, enrollments, records };
  });

  /**
   * Erase a person who applied but was never enrolled. Training, exam and fee records of a trainee must be kept, so
   * for them this is refused. The row stays without personal details, because the numbered application refers to it.
   */
  app.post('/orgs/:orgId/students/:studentId/erase', async (request) => {
    const { orgId, studentId } = studentParams.parse(request.params);
    await authorize(request, orgId, null, 'org.manage');
    const body = eraseBody.parse(request.body);
    const storageKeys = await inTransaction(app.db, async (tx) => {
      const student = await tx.selectFrom('students').selectAll().where('organization_id', '=', orgId).where('id', '=', studentId).forUpdate().executeTakeFirst();
      if (!student) throw notFound('Student');
      const enrolled = await tx.selectFrom('enrollments').select('id').where('organization_id', '=', orgId).where('student_id', '=', studentId).executeTakeFirst();
      if (enrolled) throw new AppError(422, 'RECORDS_MUST_BE_KEPT', 'This person was enrolled; training, exam and fee records must be kept');
      const admissions = await tx.selectFrom('admissions').select(['id', 'status', 'medical_certificate_file_id']).where('organization_id', '=', orgId).where('student_id', '=', studentId).forUpdate().execute();
      if (admissions.some((a) => a.status !== 'REJECTED' && a.status !== 'CANCELLED')) throw new AppError(422, 'ADMISSION_OPEN', 'Reject or cancel the open application of this person first');

      const documents = await tx.selectFrom('student_documents').select(['id', 'file_id']).where('organization_id', '=', orgId).where('student_id', '=', studentId).execute();
      const qualifications = await tx.selectFrom('student_qualifications').select('certificate_file_id').where('organization_id', '=', orgId).where('student_id', '=', studentId).execute();
      const fileIds = [...new Set([student.photo_file_id, student.signature_file_id, ...documents.map((d) => d.file_id), ...qualifications.map((q) => q.certificate_file_id), ...admissions.map((a) => a.medical_certificate_file_id)].filter((f) => f !== null).map(Number))];

      await tx.deleteFrom('student_documents').where('organization_id', '=', orgId).where('student_id', '=', studentId).execute();
      await tx.deleteFrom('student_qualifications').where('organization_id', '=', orgId).where('student_id', '=', studentId).execute();
      await tx.updateTable('admissions').set({ medical_certificate_file_id: null, review_remarks: null }).where('organization_id', '=', orgId).where('student_id', '=', studentId).execute();
      await tx.updateTable('students').set({
        full_name: 'Erased', full_name_hi: null, father_name: 'Erased', mother_name: 'Erased', guardian_name: null, guardian_relation: null,
        date_of_birth: `${student.date_of_birth.slice(0, 4)}-01-01`, is_pwd: 0, pwd_category: null, aadhaar_vault_ref: null, aadhaar_last4: null, apaar_id: null, apaar_consent_at: null,
        // The column needs a unique 10-digit number; Indian mobiles never start with 1.
        mobile: `1${String(studentId).padStart(9, '0')}`, email: null, address_line: 'Erased', village_city: 'Erased', photo_file_id: null, signature_file_id: null,
      }).where('organization_id', '=', orgId).where('id', '=', studentId).execute();
      const contacts = [student.mobile, student.email].filter((c) => c !== null);
      await tx.deleteFrom('notification_outbox').where('organization_id', '=', orgId).where('recipient', 'in', contacts).execute();
      // Old audit rows keep who did what and when, but no longer the personal details.
      const about: ['student' | 'student_document' | 'admission', number[]][] = [['student', [studentId]], ['student_document', documents.map((d) => Number(d.id))], ['admission', admissions.map((a) => Number(a.id))]];
      for (const [entity, entityIds] of about) {
        if (entityIds.length > 0) await tx.updateTable('audit_logs').set({ old_data: null, new_data: null }).where('organization_id', '=', orgId).where('entity_type', '=', entity).where('entity_id', 'in', entityIds).execute();
      }
      if (admissions.length > 0) await tx.updateTable('admission_status_history').set({ remarks: null }).where('organization_id', '=', orgId).where('admission_id', 'in', admissions.map((a) => Number(a.id))).execute();
      const files = fileIds.length > 0 ? await tx.selectFrom('files').select('storage_key').where('organization_id', '=', orgId).where('id', 'in', fileIds).execute() : [];
      if (fileIds.length > 0) await tx.deleteFrom('files').where('organization_id', '=', orgId).where('id', 'in', fileIds).execute();
      await audit(tx, request, { organizationId: orgId, instituteId: Number(student.home_institute_id), action: 'STUDENT_ERASED', entityType: 'student', entityId: studentId, newData: { reason: body.reason, files: files.length } });
      return files.map((f) => f.storage_key);
    });
    // Only after the commit: a file without a row is harmless, a row without its file is not.
    const root = resolve(config.UPLOAD_DIR);
    for (const key of storageKeys) {
      const path = resolve(join(root, key));
      if (isInside(root, path)) await unlink(path).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') request.log.error({ err: error, key }, 'erased file is still on disk'); });
    }
    return { ok: true };
  });
}
