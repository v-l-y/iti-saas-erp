import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authorize } from '../auth/context.js';
import { id, instParams } from './params.js';

const listQuery = z.object({
  batch_id: id.optional(),
  /** Only trainees SIDH has given no PRN yet: those still to be uploaded or verified. */
  without_prn: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
});

// "Valid inputs" of Annexure-II, CTS 2026 training calendar (DGT, 08.05.2026)
const GENDER = { MALE: 'Male', FEMALE: 'Female', OTHERS: 'Others' } as const;
const CATEGORY = { GENERAL: 'General', OBC: 'Other Backward Class', SC: 'Schedule Castes', ST: 'Schedule Tribes' } as const;
const QUALIFICATION = { '8TH': '8th', '10TH': '10th', '12TH': '12th', DIPLOMA: 'Diploma', GRADUATE_AND_ABOVE: 'Graduate and Above' } as const;
const PWD = { BLIND: 'Blind', DEAF: 'Deaf', MOTOR_DISABILITY: 'Motor Disability', MENTAL_DISABILITY: 'Mental Disability' } as const;
const TRAINEE_TYPE = { REGULAR: 'Trainee', PRIVATE: 'Private' } as const;

const NAME = /^[A-Za-z .'\u2013-]{1,99}$/;
const MOBILE = /^[1-9][0-9]{9}$/;
const yesNo = (v: number | boolean) => (v ? 'Yes' : 'No');

type Problem = { field: string; problem: 'MISSING' | 'CHARACTERS' | 'FORMAT' | 'OUT_OF_RANGE' };

/**
 * Trainees in the format of the SIDH admission upload (field names of Annexure-IV, values of Annexure-II). The State
 * uploads this data; the ITI hands it over or checks it. The Aadhaar number is not kept here, so UIDNumber stays empty.
 */
export function registerSidhTraineeRoutes(app: FastifyInstance): void {
  app.get('/orgs/:orgId/institutes/:instId/sidh-trainees', async (request) => {
    const { orgId, instId } = instParams.parse(request.params);
    await authorize(request, orgId, instId, 'admission.manage');
    const query = listQuery.parse(request.query);
    let q = app.db
      .selectFrom('enrollments as e')
      .innerJoin('students as s', (j) => j.onRef('s.id', '=', 'e.student_id').onRef('s.organization_id', '=', 'e.organization_id'))
      .innerJoin('reservation_categories as c', 'c.id', 's.reservation_category_id')
      .innerJoin('admissions as a', (j) => j.onRef('a.id', '=', 'e.admission_id').onRef('a.institute_id', '=', 'e.institute_id'))
      .innerJoin('batches as b', (j) => j.onRef('b.id', '=', 'e.batch_id').onRef('b.institute_id', '=', 'e.institute_id'))
      .innerJoin('trade_units as u', (j) => j.onRef('u.id', '=', 'b.trade_unit_id').onRef('u.institute_id', '=', 'b.institute_id'))
      .innerJoin('cts_trades as t', 't.id', 'u.cts_trade_id')
      .innerJoin('academic_intakes as n', 'n.id', 'b.academic_intake_id')
      .innerJoin('academic_sessions as y', 'y.id', 'n.academic_session_id')
      .innerJoin('institutes as i', 'i.id', 'e.institute_id')
      .select([
        'e.id as enrollment_id', 'e.prn', 'b.batch_code', 's.student_code', 's.full_name', 's.father_name', 's.mother_name', 's.date_of_birth',
        's.gender', 's.is_ews', 's.is_pwd', 's.pwd_category', 's.sidh_highest_qualification', 's.mobile', 's.email', 'c.sidh_category',
        'a.state_reg_number', 'a.admission_date', 'a.trainee_type', 't.name as trade_name', 'u.sidh_shift_no', 'u.unit_no', 'u.training_mode',
        'n.admission_start_date', 'n.admission_end_date', 'y.session_code', 'i.mis_code',
      ])
      .where('e.organization_id', '=', orgId)
      .where('e.institute_id', '=', instId)
      .where('e.status', 'in', ['PROVISIONAL', 'ACTIVE'])
      .orderBy('b.batch_code')
      .orderBy('s.full_name')
      .orderBy('e.id');
    if (query.batch_id) q = q.where('e.batch_id', '=', query.batch_id);
    if (query.without_prn) q = q.where('e.prn', 'is', null);

    const trainees = (await q.execute()).map((r) => {
      const problems: Problem[] = [];
      const check = (field: string, value: string | null, valid: RegExp, problem: Problem['problem']) => {
        if (!value) problems.push({ field, problem: 'MISSING' });
        else if (!valid.test(value)) problems.push({ field, problem });
      };
      check('StateRegNumber', r.state_reg_number, /^[A-Za-z0-9]+$/, 'CHARACTERS');
      check('TraineeName', r.full_name, NAME, 'CHARACTERS');
      check('FatherGuardianName', r.father_name, NAME, 'CHARACTERS');
      check('MotherName', r.mother_name, NAME, 'CHARACTERS');
      check('MobileNumber', r.mobile, MOBILE, 'FORMAT');
      check('EmailID', r.email, /^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'FORMAT');
      if (!r.admission_date) problems.push({ field: 'AdmissionDate', problem: 'MISSING' });
      else if (r.admission_date > r.admission_end_date || (r.admission_start_date && r.admission_date < r.admission_start_date)) {
        problems.push({ field: 'AdmissionDate', problem: 'OUT_OF_RANGE' });
      }
      return {
        enrollment_id: Number(r.enrollment_id),
        student_code: r.student_code,
        batch_code: r.batch_code,
        prn: r.prn,
        problems,
        record: {
          StateRegNumber: r.state_reg_number ?? '',
          TraineeName: r.full_name,
          UIDNumber: '',
          DateOfBirth: r.date_of_birth,
          Gender: GENDER[r.gender],
          Category: CATEGORY[r.sidh_category],
          FatherGuardianName: r.father_name,
          MotherName: r.mother_name,
          MobileNumber: r.mobile,
          EmailID: r.email ?? '',
          Session: r.session_code,
          AdmissionDate: r.admission_date ?? '',
          HighestQualification: QUALIFICATION[r.sidh_highest_qualification],
          Trade: r.trade_name,
          Shift: String(r.sidh_shift_no),
          Unit: String(r.unit_no),
          IsTraineeDualMode: yesNo(r.training_mode === 'DST'),
          MISITICode: r.mis_code,
          PersonwithDisability: yesNo(r.is_pwd),
          PWDcategory: r.pwd_category ? PWD[r.pwd_category] : '',
          EconomicWeakerSection: yesNo(r.is_ews),
          TraineeType: TRAINEE_TYPE[r.trainee_type],
        },
      };
    });
    // Annexure-II asks to record who prepared the data. Only the fact is kept, not the personal data.
    await audit(app.db, request, { organizationId: orgId, instituteId: instId, action: 'SIDH_TRAINEE_LIST_OPENED', entityType: 'institute', entityId: instId, newData: { batch_id: query.batch_id ?? null, trainees: trainees.length } });
    return { trainees };
  });
}
