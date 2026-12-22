import { sql } from 'kysely';
import { inTransaction, type Database } from '../db/index.js';

export interface PrnCutoffResult {
  deactivated: number;
}

/**
 * After an intake's prn_cutoff_date, PROVISIONAL enrollments without a PRN become DEACTIVATED.
 * Runs in one transaction; each status change is written to enrollment_status_history and audit_logs.
 */
export async function runPrnCutoff(db: Database): Promise<PrnCutoffResult> {
  const result: PrnCutoffResult = { deactivated: 0 };
  await inTransaction(db, async (tx) => {
    const rows = await tx
      .selectFrom('enrollments as e')
      .innerJoin('admissions as a', (j) => j.onRef('a.institute_id', '=', 'e.institute_id').onRef('a.id', '=', 'e.admission_id'))
      .innerJoin('batches as b', (j) => j.onRef('b.institute_id', '=', 'e.institute_id').onRef('b.id', '=', 'e.batch_id'))
      .innerJoin('academic_intakes as i', 'i.id', 'b.academic_intake_id')
      .select(['e.id', 'e.organization_id', 'e.institute_id', 'e.created_by', 'e.current_course_year', 'i.prn_cutoff_date'])
      .where('e.status', '=', 'PROVISIONAL')
      .where('e.prn', 'is', null)
      .where('i.prn_cutoff_date', 'is not', null)
      .where('i.prn_cutoff_date', '<', sql<string>`UTC_DATE()`)
      .forUpdate()
      .execute();

    for (const row of rows) {
      const actor = Number(row.created_by);
      const reason = `No PRN issued by the intake cut-off date (${row.prn_cutoff_date})`;
      await tx
        .updateTable('enrollments')
        .set({
          status: 'DEACTIVATED',
          ended_at: sql<Date>`UTC_TIMESTAMP()`,
          ended_by: actor,
          ended_reason: reason,
          seat_released: 0,
        })
        .where('id', '=', row.id)
        .execute();
      await tx
        .insertInto('enrollment_status_history')
        .values({
          organization_id: row.organization_id,
          institute_id: row.institute_id,
          enrollment_id: row.id,
          from_status: 'PROVISIONAL',
          to_status: 'DEACTIVATED',
          from_course_year: row.current_course_year,
          to_course_year: row.current_course_year,
          reason,
          changed_by: actor,
        })
        .execute();
      await tx
        .insertInto('audit_logs')
        .values({
          organization_id: row.organization_id,
          institute_id: row.institute_id,
          action: 'ENROLLMENT_DEACTIVATED',
          entity_type: 'enrollment',
          entity_id: row.id,
          outcome: 'SUCCESS',
          old_data: JSON.stringify({ status: 'PROVISIONAL' }),
          new_data: JSON.stringify({ status: 'DEACTIVATED', reason }),
          request_id: 'worker',
        })
        .execute();
      result.deactivated += 1;
    }
  });
  return result;
}
