import { expect, type APIRequestContext } from '@playwright/test';

export const staffPassword = 'Staff-pass-2026';
const apiUrl = process.env.E2E_API_URL ?? 'http://127.0.0.1:3100';
const platformEmail = process.env.E2E_PLATFORM_EMAIL ?? 'platform@e2e.test';
const platformPassword = process.env.E2E_PLATFORM_PASSWORD ?? 'Platform-pass-2026';

/**
 * An ITI made through the API: its training starts on 1 September of `sessionYear`, with one Electrician
 * batch and staff `<code>-<role>@e2e.test`. `code` keeps the data of each test apart.
 */
export async function makeSchool(request: APIRequestContext, code: string, misCode: string, roles: string[], tradeCode = 'ELEC', sessionYear = 2025) {
  async function call(method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, token: string | null, data?: object) {
    const res = await request.fetch(`${apiUrl}${path}`, { method, data, headers: token ? { authorization: `Bearer ${token}` } : {} });
    expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBeTruthy();
    return res.json();
  }
  const login = async (email: string, password = staffPassword) => (await call('POST', '/auth/login', null, { login: email, password })).token as string;

  const platform = await login(platformEmail, platformPassword);
  const bihar = (await call('GET', '/masters/states', platform)).states.find((s: { code: string }) => s.code === 'BR');
  const patna = (await call('GET', `/masters/districts?state_id=${bihar.id}`, platform)).districts.find((d: { name: string }) => d.name === 'Patna');
  const place = { address_line: 'Main Road', village_city: 'Patna', district_id: patna.id, state_id: bihar.id, pin_code: '800001' };
  const sessions = (await call('GET', '/masters/academic-sessions', platform)).sessions as { id: number; session_year: number }[];
  const sessionId = sessions.find((s) => s.session_year === sessionYear)?.id
    ?? (await call('POST', '/platform/academic-sessions', platform, { session_year: sessionYear, session_code: `E2E${sessionYear}`, label: `${sessionYear}-${sessionYear - 1998}` })).sessionId;
  const intakes = (await call('GET', '/masters/intakes', platform)).intakes as { id: number; academic_session_id: number; training_pattern: string }[];
  const intakeId = intakes.find((i) => i.academic_session_id === sessionId && i.training_pattern === 'REGULAR')?.id
    ?? (await call('POST', '/platform/intakes', platform, {
      academic_session_id: sessionId, training_pattern: 'REGULAR', admission_start_date: `${sessionYear}-06-01`, admission_end_date: `${sessionYear}-10-15`,
      training_start_date: `${sessionYear}-09-01`, training_period_end_date: `${sessionYear + 1}-08-31`, age_cutoff_date: `${sessionYear}-08-17`, source_order_reference: 'E2E order', status: 'ACTIVE',
    })).intakeId;

  const org = await call('POST', '/platform/organizations', platform, {
    code: `e2e-${code}`, legal_name: `E2E ${code} Society`, display_name: `E2E ${code} Society`, org_type: 'SOCIETY', plan_code: 'TRIAL', admin: { email: `${code}-admin@e2e.test` },
  });
  await call('POST', '/auth/invitations/accept', null, { token: org.invitation.token, name: 'E2E Admin', password: staffPassword });
  const admin = await login(`${code}-admin@e2e.test`);
  const orgPath = `/orgs/${org.organizationId}`;
  const trade = (await call('GET', '/masters/trades', admin)).trades.find((t: { dgt_trade_code: string }) => t.dgt_trade_code === tradeCode);
  const category = (await call('GET', `/masters/reservation-categories?state_id=${bihar.id}`, admin)).categories.find((c: { code: string }) => c.code === 'UR');

  /** An institute with one unit and one batch of the trade. */
  async function addInstitute(name: string, mis_code: string) {
    const { instituteId } = await call('POST', `${orgPath}/institutes`, admin, { official_name: name, mis_code, ownership: 'GOVT', ...place });
    const base = `${orgPath}/institutes/${instituteId}`;
    const { shiftId } = await call('POST', `${base}/shifts`, admin, { code: 'S1', name: 'First', start_time: '08:00', end_time: '14:00' });
    const { tradeUnitId } = await call('POST', `${base}/trade-units`, admin, { cts_trade_id: trade.id, shift_id: shiftId, sidh_shift_no: 1, unit_no: 1, affiliation_body: 'NCVT', sanctioned_seats: 20 });
    await call('PUT', `${base}/seat-matrix`, admin, { academic_session_id: sessionId, rows: [{ trade_unit_id: tradeUnitId, seats_in_matrix: 20, mapped_instructors: 1 }] });
    const { batchId } = await call('POST', `${base}/batches`, admin, { trade_unit_id: tradeUnitId, academic_intake_id: intakeId, seat_capacity: 20 });

    const addStudent = async (fullName: string, mobile: string) => (await call('POST', `${orgPath}/students`, admin, {
      home_institute_id: instituteId, full_name: fullName, father_name: 'Ram Kumar', mother_name: 'Sita Devi', date_of_birth: '2008-01-15', gender: 'FEMALE',
      reservation_category_id: category.id, sidh_highest_qualification: '10TH', mobile, ...place,
    })).studentId as number;
    async function applyFor(student_id: number, batch_id: number = batchId, application_date = `${sessionYear}-08-20`): Promise<number> {
      const { admissionId } = await call('POST', `${base}/admissions`, admin, {
        student_id, batch_id, application_date, admission_mode: 'MERIT', seat_category_id: category.id, medical_fit_on: application_date,
      });
      await call('POST', `${base}/admissions/${admissionId}/submit`, admin);
      return admissionId;
    }
    const approve = (admissionId: number, admission_date = `${sessionYear}-08-20`) => call('POST', `${base}/admissions/${admissionId}/approve`, admin, { admission_date, missing_documents_reason: 'Originals seen' });
    const apply = async (fullName: string, mobile: string) => applyFor(await addStudent(fullName, mobile));
    async function enroll(fullName: string, mobile: string): Promise<{ enrollmentId: number; feeAccountId: number | null }> {
      const admissionId = await apply(fullName, mobile);
      await approve(admissionId);
      return call('POST', `${base}/enrollments`, admin, { admission_id: admissionId });
    }
    /** A PRN after the Aadhaar check, which makes the enrollment active. */
    const verify = (enrollmentId: number, prn: string) => call('POST', `${base}/enrollments/${enrollmentId}/verification`, admin, { method: 'AADHAAR', status: 'VERIFIED', consent_collected_at: `${sessionYear}-09-01`, prn_issued: prn });
    /** A course year of the batch, once someone is enrolled. */
    const courseYearId = async (year = 1) => (await call('GET', `${base}/attendance/course-years`, admin)).courseYears.find((y: { course_year: number }) => y.course_year === year).id as number;
    return { instituteId, base, tradeUnitId, batchId, addStudent, applyFor, approve, apply, enroll, verify, courseYearId };
  }

  const first = await addInstitute(`Govt ITI E2E ${code}`, misCode);
  for (const role of roles) {
    const invited = await call('POST', `${orgPath}/invitations`, admin, { email: `${code}-${role.toLowerCase()}@e2e.test`, role_code: role, institute_id: first.instituteId });
    await call('POST', '/auth/invitations/accept', null, { token: invited.token, name: `E2E ${role}`, password: staffPassword });
  }
  return { ...first, call, platform, admin, orgPath, tradeId: trade.id as number, intakeId, addInstitute };
}
