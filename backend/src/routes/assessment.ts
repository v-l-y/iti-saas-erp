import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import { indianDate } from '../dates.js';
import { inTransaction } from '../db/index.js';
import { AppError } from '../errors.js';
import { assertKnownTrainees, courseYearTrainees, loadCourseYear } from '../services/course-years.js';
import { componentKey, formativeMarks, formativeScheme } from '../services/formative.js';
import { courseYearParams, id, isoDate } from './params.js';

const marksNumber = z.number().min(0).max(9999.99).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'At most 2 decimal places');

export const formativeMarksBody = z.object({
  assessment_component: z.string().trim().min(1).max(80),
  assessed_by_party: z.enum(['ITI', 'INDUSTRY']).optional(),
  max_marks: marksNumber.refine((v) => v > 0, 'Must be positive'),
  assessed_on: isoDate.nullish(),
  /** The instructor who assessed; left out = unchanged. */
  assessed_by_staff_id: id.nullish(),
  /** marks_obtained null removes the trainee's mark. */
  marks: z.array(z.object({ enrollment_id: id, marks_obtained: marksNumber.nullable() })).min(1).max(200),
});

export function registerAssessmentRoutes(app: FastifyInstance): void {
  app.get('/orgs/:orgId/institutes/:instId/assessment/course-years/:courseYearId/marks', async (request) => {
    const { orgId, instId, courseYearId } = courseYearParams.parse(request.params);
    await authorize(request, orgId, instId, 'training.view');
    const year = await loadCourseYear(app.db, orgId, instId, courseYearId);
    const { isDst, schemeMax } = await formativeScheme(app.db, instId, year);
    const sheet = await formativeMarks(app.db, instId, year.id);
    const trainees = (await courseYearTrainees(app.db, instId, year))
      .map((t) => ({ trainee: t, own: sheet.of(t.enrollment_id) }))
      .filter(({ trainee, own }) => own.marks.size > 0 || trainee.ended_on === null || trainee.status === 'COMPLETED')
      .map(({ trainee: t, own }) => {
        const total = sheet.total(t.enrollment_id, isDst, schemeMax);
        return {
          enrollment_id: t.enrollment_id, student_code: t.student_code, student_name: t.student_name, father_name: t.father_name, enrollment_status: t.status, locked: own.locked,
          marks: sheet.components.map((c) => own.marks.get(componentKey(c.assessed_by_party, c.assessment_component)) ?? null),
          total_marks: total.marks, total_max: total.max, pct: total.pct, problem: total.problem,
        };
      });
    const staff = await app.db.selectFrom('staff_members').select(['id', 'full_name', 'designation', 'status']).where('institute_id', '=', instId).orderBy('full_name').execute();
    const used = new Set(sheet.components.map((c) => c.assessed_by_staff_id));
    return {
      is_dst: isDst, scheme_max_marks: schemeMax, components: sheet.components, trainees,
      assessors: staff.filter((s) => s.status === 'ACTIVE' || used.has(Number(s.id))).map((s) => ({ id: Number(s.id), name: s.full_name, designation: s.designation })),
    };
  });

  app.put('/orgs/:orgId/institutes/:instId/assessment/course-years/:courseYearId/marks', async (request) => {
    const { orgId, instId, courseYearId } = courseYearParams.parse(request.params);
    const { user } = await authorize(request, orgId, instId, 'training.manage');
    const body = formativeMarksBody.parse(request.body);
    const party = body.assessed_by_party ?? 'ITI';
    const max = body.max_marks;
    if (body.marks.some((m) => m.marks_obtained !== null && m.marks_obtained > max)) throw new AppError(422, 'FA_MARKS_ABOVE_MAX', 'Marks cannot be more than the maximum marks');
    const result = await inTransaction(app.db, async (tx) => {
      const year = await loadCourseYear(tx, orgId, instId, courseYearId, true);
      if (body.assessed_on && (body.assessed_on < year.start || body.assessed_on > indianDate())) {
        throw new AppError(422, 'ASSESSMENT_DATE_INVALID', 'The assessment date must be after training started and not in the future', { training_start_date: year.start });
      }
      const { isDst } = await formativeScheme(tx, instId, year);
      if (party === 'INDUSTRY' && !isDst) throw new AppError(422, 'INDUSTRY_MARKS_DST_ONLY', 'Only a DST batch has marks from the industry partner');
      if (body.assessed_by_staff_id != null && !(await tx.selectFrom('staff_members').select('id').where('institute_id', '=', instId).where('id', '=', body.assessed_by_staff_id).executeTakeFirst())) {
        throw new AppError(422, 'UNKNOWN_STAFF', 'This person is not on the staff of the institute');
      }
      const trainees = new Map((await courseYearTrainees(tx, instId, year)).map((t) => [t.enrollment_id, t]));
      assertKnownTrainees(body.marks, trainees);

      // The database compares names without case, so "unit test 1" is the existing "Unit Test 1".
      const existing = await tx
        .selectFrom('formative_assessment_marks')
        .select(['enrollment_id', 'assessment_component', 'marks_obtained', 'max_marks', 'assessed_on', 'assessed_by_staff_id'])
        .where('institute_id', '=', instId)
        .where('batch_course_year_id', '=', year.id)
        .where('assessment_component', '=', body.assessment_component)
        .where('assessed_by_party', '=', party)
        .execute();
      const component = existing[0]?.assessment_component ?? body.assessment_component;
      const before = new Map(existing.map((r) => [Number(r.enrollment_id), Number(r.marks_obtained)]));
      const maxChanged = existing.some((r) => Number(r.max_marks) !== max);
      const changed = body.marks.filter((m) => (before.get(m.enrollment_id) ?? null) !== m.marks_obtained);
      const lockedIds = new Set((await tx.selectFrom('formative_assessment_marks').select('enrollment_id').distinct().where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('locked_at', 'is not', null).execute()).map((r) => Number(r.enrollment_id)));
      const locked = changed.find((m) => lockedIds.has(m.enrollment_id))?.enrollment_id ?? (maxChanged ? [...before.keys()].find((e) => lockedIds.has(e)) : undefined);
      if (locked !== undefined) throw new AppError(422, 'FA_LOCKED', 'These marks are already uploaded to SIDH and cannot be changed', { enrollment_id: locked });
      const left = changed.find((m) => m.marks_obtained !== null && trainees.get(m.enrollment_id)!.ended_on !== null && trainees.get(m.enrollment_id)!.status !== 'COMPLETED');
      if (left) throw new AppError(422, 'TRAINEE_HAS_LEFT', 'This trainee has left', { enrollment_id: left.enrollment_id });

      const removed = changed.filter((m) => m.marks_obtained === null).map((m) => m.enrollment_id);
      const entered = changed.filter((m) => m.marks_obtained !== null);
      const ofComponent = tx.updateTable('formative_assessment_marks').where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('assessment_component', '=', component).where('assessed_by_party', '=', party);
      if (removed.length > 0) {
        await tx.deleteFrom('formative_assessment_marks').where('institute_id', '=', instId).where('batch_course_year_id', '=', year.id).where('assessment_component', '=', component).where('assessed_by_party', '=', party).where('enrollment_id', 'in', removed).execute();
      }
      if (entered.length > 0) {
        await tx
          .insertInto('formative_assessment_marks')
          .values(entered.map((m) => ({
            organization_id: orgId, institute_id: instId, enrollment_id: m.enrollment_id, batch_course_year_id: year.id, assessment_component: component, assessed_by_party: party,
            max_marks: String(max), marks_obtained: String(m.marks_obtained), assessed_on: body.assessed_on === undefined ? existing[0]?.assessed_on ?? null : body.assessed_on,
            assessed_by_staff_id: body.assessed_by_staff_id === undefined ? existing[0]?.assessed_by_staff_id ?? null : body.assessed_by_staff_id, entered_by: user.id,
          })))
          .onDuplicateKeyUpdate({ max_marks: sql`VALUES(max_marks)`, marks_obtained: sql`VALUES(marks_obtained)`, entered_by: sql`VALUES(entered_by)` })
          .execute();
      }
      if (maxChanged) {
        const touched = new Set(changed.map((m) => m.enrollment_id));
        if ([...before].some(([e, marks]) => !touched.has(e) && marks > max)) throw new AppError(422, 'FA_MARKS_ABOVE_MAX', 'Marks cannot be more than the maximum marks');
        await ofComponent.set({ max_marks: String(max) }).execute();
      }
      // The date belongs to the component, not to one trainee; it is not part of what SIDH locks.
      const dateChanged = body.assessed_on !== undefined && existing.some((r) => r.assessed_on !== body.assessed_on);
      if (dateChanged) await ofComponent.set({ assessed_on: body.assessed_on }).execute();
      const staffId = (value: number | bigint | null | undefined) => (value == null ? null : Number(value));
      const assessorChanged = body.assessed_by_staff_id !== undefined && existing.some((r) => staffId(r.assessed_by_staff_id) !== staffId(body.assessed_by_staff_id));
      if (assessorChanged) await ofComponent.set({ assessed_by_staff_id: staffId(body.assessed_by_staff_id) }).execute();
      if (changed.length > 0 || maxChanged || dateChanged || assessorChanged) {
        await audit(tx, request, {
          organizationId: orgId, instituteId: instId, action: 'FORMATIVE_MARKS_SAVED', entityType: 'batch_course_year', entityId: year.id,
          oldData: { max_marks: existing[0] ? Number(existing[0].max_marks) : null, marks: changed.filter((m) => before.has(m.enrollment_id)).map((m) => ({ enrollment_id: m.enrollment_id, marks_obtained: before.get(m.enrollment_id) })) },
          newData: { assessment_component: component, assessed_by_party: party, max_marks: max, assessed_on: body.assessed_on ?? null, assessed_by_staff_id: body.assessed_by_staff_id, marks: changed },
        });
      }
      return { saved: entered.length, removed: removed.length };
    });
    return { ok: true, ...result };
  });
}
