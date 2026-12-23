import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import DataTable from 'primevue/datatable';
import { clearToken } from '../src/auth/token';
import { chooseSelect, createTestContext, membership, mockResponse, selectOptions, stubFetch } from './helpers';
import StudentsView from '../src/views/StudentsView.vue';
import AdmissionsView from '../src/views/AdmissionsView.vue';
import EnrollmentsView from '../src/views/EnrollmentsView.vue';
import FeeSetupView from '../src/views/FeeSetupView.vue';
import FeeApprovalsView from '../src/views/FeeApprovalsView.vue';
import FeeAccountsView from '../src/views/FeeAccountsView.vue';
import FeeCollectionView from '../src/views/FeeCollectionView.vue';
import FeeReportsView from '../src/views/FeeReportsView.vue';

afterEach(() => {
  clearToken();
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const instituteSummary = (id: number, name: string) => ({
  id,
  official_name: name,
  short_name: null,
  mis_code: `GR100000${id}`,
  ownership: 'GOVT' as const,
  village_city: 'Patna',
  district_id: 26,
  state_id: 4,
  status: 'ACTIVE' as const,
  affiliation_valid_until: null,
});

function orgAdminContext(activeInstituteId = 10) {
  return createTestContext('/login', (auth) => {
    auth.user = { id: 1, name: 'Admin One', userType: 'STAFF' };
    auth.memberships = [
      membership({
        membershipId: 1,
        organization: { id: 1, name: 'Shiksha Society', status: 'ACTIVE' },
        role: { code: 'ORG_ADMIN', name: 'Organization administrator' },
      }),
    ];
    auth.activeOrgId = 1;
    auth.institutes = [instituteSummary(10, 'Govt ITI Patna'), instituteSummary(20, 'Govt ITI Gaya')];
    auth.activeInstituteId = activeInstituteId;
    auth.initialized = true;
  });
}

const studentRow = {
  id: 5,
  organization_id: 1,
  home_institute_id: 10,
  student_code: 'STU-1',
  full_name: 'Asha Kumari',
  full_name_hi: null,
  father_name: 'Ram Kumar',
  mother_name: 'Sita Devi',
  guardian_name: null,
  guardian_relation: null,
  date_of_birth: '2008-01-01',
  gender: 'FEMALE',
  reservation_category_id: 1,
  is_ews: 0,
  is_pwd: 0,
  pwd_category: null,
  sidh_highest_qualification: '10TH',
  tenth_subjects: null,
  aadhaar_last4: '1234',
  apaar_id: null,
  mobile: '9876543210',
  email: 'asha@example.in',
  address_line: 'Ward 1',
  village_city: 'Patna',
  district_id: 26,
  state_id: 4,
  domicile_state_id: null,
  pin_code: '800001',
  enrollment_id: null,
  enrollment_status: null,
};

describe('StudentsView', () => {
  it('edits a student without sending home_institute_id or student_code', async () => {
    const { pinia, router } = await orgAdminContext();
    let patchBody: Record<string, unknown> | null = null;
    stubFetch((url, init) => {
      if (url === '/api/masters/states') return mockResponse(200, { states: [{ id: 4, code: 'BR', name: 'Bihar' }] });
      if (url === '/api/orgs/1/students?institute_id=10&limit=200') return mockResponse(200, { students: [studentRow] });
      if (url === '/api/orgs/1/students/5' && (!init?.method || init.method === 'GET')) {
        return mockResponse(200, { student: studentRow, documents: [], qualifications: [] });
      }
      if (url === '/api/masters/districts?state_id=4') return mockResponse(200, { districts: [{ id: 26, state_id: 4, name: 'Patna' }] });
      if (url === '/api/masters/reservation-categories?state_id=4') {
        return mockResponse(200, { categories: [{ id: 1, state_id: 4, code: 'GEN', name: 'General', sidh_category: 'GENERAL' }] });
      }
      if (url === '/api/orgs/1/students/5' && init?.method === 'PATCH') {
        patchBody = JSON.parse(String(init.body));
        return mockResponse(200, { ok: true });
      }
      throw new Error(`Unexpected ${init?.method ?? 'GET'} ${url}`);
    });

    const wrapper = mount(StudentsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    wrapper.findAllComponents(DataTable)[0]!.vm.$emit('row-select', { data: studentRow });
    await flushPromises();
    await wrapper.find('[data-testid="edit-student"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="student-form"]').trigger('submit');
    await flushPromises();

    expect(patchBody).not.toBeNull();
    expect(patchBody).not.toHaveProperty('home_institute_id');
    expect(patchBody).not.toHaveProperty('student_code');
    expect(patchBody!.full_name).toBe('Asha Kumari');
    expect(patchBody!.reservation_category_id).toBe(1);
  });
});

describe('AdmissionsView', () => {
  it('creates an admission using all visible students and reloads the list', async () => {
    const { pinia, router } = await orgAdminContext();
    let postBody: Record<string, unknown> | null = null;
    const urls: string[] = [];
    stubFetch((url, init) => {
      urls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url === '/api/orgs/1/institutes/10/admissions' && (!init?.method || init.method === 'GET')) {
        return mockResponse(200, { admissions: [] });
      }
      if (url === '/api/orgs/1/institutes/10/batches') {
        return mockResponse(200, {
          batches: [
            {
              id: 3, institute_id: 10, trade_unit_id: 1, academic_intake_id: 2, batch_code: 'B1', seat_capacity: 20,
              status: 'PLANNED', trade_name: 'Electrician', duration_months: 24, unit_no: 1, sidh_shift_no: 1,
              training_pattern: 'REGULAR', admission_start_date: null, admission_end_date: '2026-08-31',
              training_start_date: null, training_period_end_date: null, session_label: '2026-27',
            },
          ],
        });
      }
      if (url === '/api/orgs/1/students') return mockResponse(200, { students: [studentRow] });
      if (url === '/api/masters/reservation-categories?state_id=4') {
        return mockResponse(200, { categories: [{ id: 1, state_id: 4, code: 'GEN', name: 'General', sidh_category: 'GENERAL' }] });
      }
      if (url === '/api/masters/districts?state_id=4') return mockResponse(200, { districts: [{ id: 26, state_id: 4, name: 'Patna' }] });
      if (url === '/api/masters/admission-policy?state_id=4') return mockResponse(200, { state: { id: 4, code: 'UP', name: 'Uttar Pradesh' }, policy: null });
      if (url === '/api/masters/horizontal-quotas?state_id=4') return mockResponse(200, { quotas: [{ id: 7, state_id: 4, code: 'PWD', name: 'Persons with disability', is_disability: true }] });
      if (url === '/api/orgs/1/institutes/10/admissions' && init?.method === 'POST') {
        postBody = JSON.parse(String(init.body));
        return mockResponse(201, { admissionId: 44 });
      }
      throw new Error(`Unexpected ${init?.method ?? 'GET'} ${url}`);
    });

    const wrapper = mount(AdmissionsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    const addButton = wrapper.findAll('button').find((b) => b.text().includes('Add admission'));
    await addButton!.trigger('click');
    await flushPromises();

    const studentCall = urls.find((u) => u.endsWith('GET /api/orgs/1/students'));
    expect(studentCall).toBeTruthy();
    await chooseSelect(wrapper, '#adm-student', '5');
    await chooseSelect(wrapper, '#adm-batch', '3');
    await chooseSelect(wrapper, '#adm-category', '1');
    await chooseSelect(wrapper, '#adm-quota', '7');
    // Outside Bihar: no ITICAT, the State's own seats and rounds, and a note that its rules are not entered.
    const values = (selector: string) => selectOptions(wrapper, selector).map((o) => (o as { value: string }).value);
    expect(values('#adm-mode')).not.toContain('ITICAT');
    expect(values('#adm-pool')).toEqual(expect.arrayContaining(['STATE', 'OTHER_STATE']));
    expect(values('#adm-round')).toContain('ROUND_6');
    expect(wrapper.find('#adm-roll').exists()).toBe(false);
    expect(wrapper.find('[data-testid="state-hint"]').text()).toContain('Uttar Pradesh');
    await wrapper.find('[data-testid="admission-form"]').trigger('submit');
    await flushPromises();

    expect(postBody).not.toBeNull();
    expect(postBody).toMatchObject({
      student_id: 5,
      batch_id: 3,
      seat_category_id: 1,
      horizontal_quota_id: 7,
      admission_mode: 'MERIT',
      trainee_type: 'REGULAR',
      seat_pool: 'NOT_APPLICABLE',
      counselling_round: 'NOT_APPLICABLE',
    });
    expect(urls.filter((u) => u === 'GET /api/orgs/1/institutes/10/admissions').length).toBeGreaterThanOrEqual(1);
  });

  it('approves an admission with a medical certificate document', async () => {
    const { pinia, router } = await orgAdminContext();
    const admission = {
      id: 21, institute_id: 10, student_id: 5, batch_id: 3, application_number: 'APP-1', state_reg_number: null,
      trainee_type: 'REGULAR', application_date: '2026-08-02', admission_date: null, admission_mode: 'MERIT',
      iticat_roll_number: null, merit_rank: null, seat_category_id: 1, horizontal_quota_id: null, seat_pool: 'NOT_APPLICABLE',
      counselling_round: 'NOT_APPLICABLE', status: 'SUBMITTED', reviewed_at: null, review_remarks: null,
      student_code: 'STU-1', student_name: 'Asha Kumari', mobile: '9876543210', batch_code: 'B1',
      enrollment_id: null, enrollment_status: null,
    };
    let approveBody: Record<string, unknown> | null = null;
    stubFetch((url, init) => {
      if (url === '/api/orgs/1/institutes/10/admissions' && (!init?.method || init.method === 'GET')) {
        return mockResponse(200, { admissions: [admission] });
      }
      if (url === '/api/orgs/1/institutes/10/admissions/21' && (!init?.method || init.method === 'GET')) {
        return mockResponse(200, { admission, statusHistory: [], documents: [{ doc_type: 'MARKSHEET', required: true, status: 'UPLOADED' }, { doc_type: 'AADHAAR', required: false, status: 'MISSING' }] });
      }
      if (url === '/api/orgs/1/students/5') {
        return mockResponse(200, {
          student: studentRow,
          documents: [
            { id: 9, doc_type: 'OTHER', document_number: null, issued_by: null, issue_date: null, status: 'VERIFIED', remarks: null, verified_at: null, created_at: '2026-08-01T00:00:00Z', file_id: 71, original_name: 'medical.pdf', mime_type: 'application/pdf', size_bytes: 100 },
            { id: 10, doc_type: 'CASTE', document_number: null, issued_by: null, issue_date: null, status: 'UPLOADED', remarks: null, verified_at: null, created_at: '2026-08-01T00:00:00Z', file_id: 72, original_name: 'caste.pdf', mime_type: 'application/pdf', size_bytes: 100 },
          ],
        });
      }
      if (url === '/api/orgs/1/institutes/10/admissions/21/approve' && init?.method === 'POST') {
        approveBody = JSON.parse(String(init.body));
        return mockResponse(200, { ok: true });
      }
      throw new Error(`Unexpected ${init?.method ?? 'GET'} ${url}`);
    });

    const wrapper = mount(AdmissionsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    wrapper.findAllComponents(DataTable)[0]!.vm.$emit('row-select', { data: admission });
    await flushPromises();
    await chooseSelect(wrapper, '#adm-act-cert', '71');
    expect(wrapper.find('[data-testid="document-checklist"]').text()).toContain('MARKSHEET');
    await wrapper.find('#adm-act-missing').setValue('Originals seen');
    const approveButton = wrapper.findAll('button').find((b) => b.text() === 'Approve');
    await approveButton!.trigger('click');
    await flushPromises();

    expect(approveBody).not.toBeNull();
    expect(approveBody).toMatchObject({ medical_certificate_file_id: 71, missing_documents_reason: 'Originals seen' });
  });
});

describe('EnrollmentsView', () => {
  it('offers approved admissions of the same student in other institutes for transfer', async () => {
    const { pinia, router } = await orgAdminContext();
    const enrollment = {
      id: 31, institute_id: 10, admission_id: 21, student_id: 5, batch_id: 3, current_course_year: 1,
      prn: null, status: 'PROVISIONAL', enrolled_at: '2026-08-01T00:00:00Z', confirmed_at: null, ended_at: null,
      ended_reason: null, seat_released: 0, transferred_from_enrollment_id: null,
      student_code: 'STU-1', student_name: 'Asha Kumari', batch_code: 'B1', application_number: 'APP-1', fee_account_id: 9,
    };
    let transferBody: Record<string, unknown> | null = null;
    stubFetch((url, init) => {
      if (url === '/api/orgs/1/institutes/10/enrollments' && (!init?.method || init.method === 'GET')) {
        return mockResponse(200, { enrollments: [enrollment] });
      }
      if (url === '/api/orgs/1/institutes/10/enrollments/31') {
        return mockResponse(200, { enrollment, statusHistory: [], verifications: [], feeAccount: null });
      }
      if (url === '/api/orgs/1/institutes/20/admissions?status=APPROVED') {
        return mockResponse(200, {
          admissions: [
            {
              id: 77, institute_id: 20, student_id: 5, batch_id: 8, application_number: 'APP-2', state_reg_number: null,
              trainee_type: 'REGULAR', application_date: '2026-08-02', admission_date: '2026-08-03', admission_mode: 'MERIT',
              iticat_roll_number: null, merit_rank: null, seat_category_id: 1, horizontal_quota_id: null, seat_pool: 'NOT_APPLICABLE',
              counselling_round: 'NOT_APPLICABLE', status: 'APPROVED', reviewed_at: null, review_remarks: null,
              student_code: 'STU-1', student_name: 'Asha Kumari', mobile: '9876543210', batch_code: 'B2',
              enrollment_id: null, enrollment_status: null,
            },
            {
              id: 78, institute_id: 20, student_id: 99, batch_id: 8, application_number: 'APP-3', state_reg_number: null,
              trainee_type: 'REGULAR', application_date: '2026-08-02', admission_date: null, admission_mode: 'MERIT',
              iticat_roll_number: null, merit_rank: null, seat_category_id: 1, horizontal_quota_id: null, seat_pool: 'NOT_APPLICABLE',
              counselling_round: 'NOT_APPLICABLE', status: 'APPROVED', reviewed_at: null, review_remarks: null,
              student_code: 'STU-2', student_name: 'Other Student', mobile: '9876543211', batch_code: 'B2',
              enrollment_id: null, enrollment_status: null,
            },
          ],
        });
      }
      if (url === '/api/orgs/1/institutes/10/enrollments/31/transfer' && init?.method === 'POST') {
        transferBody = JSON.parse(String(init.body));
        return mockResponse(200, { ok: true, status: 'TRANSFERRED_OUT', enrollmentId: 88, feeAccountId: null });
      }
      throw new Error(`Unexpected ${init?.method ?? 'GET'} ${url}`);
    });

    const wrapper = mount(EnrollmentsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    wrapper.findAllComponents(DataTable)[0]!.vm.$emit('row-select', { data: enrollment });
    await flushPromises();

    expect(selectOptions(wrapper, '#tr-admission')).toEqual([
      { value: '77', label: 'APP-2 — Govt ITI Gaya (B2)' },
    ]);
    await chooseSelect(wrapper, '#tr-admission', '77');
    const transferForm = wrapper.findAll('form').find((f) => f.find('#tr-admission').exists());
    await transferForm!.trigger('submit');
    await flushPromises();
    expect(transferBody).toEqual({ to_admission_id: 77, exception_order_reference: null });
  });
});

describe('FeeSetupView', () => {
  it('lets an institute accountant edit a draft but not activate an organization template', async () => {
    const { pinia, router } = await createTestContext('/login', (auth) => {
      auth.user = { id: 2, name: 'Accountant', userType: 'STAFF' };
      auth.memberships = [
        membership({
          membershipId: 3,
          institute: { id: 10, name: 'Govt ITI Patna' },
          role: { code: 'ACCOUNTANT', name: 'Accountant' },
        }),
      ];
      auth.activeOrgId = 1;
      auth.institutes = [instituteSummary(10, 'Govt ITI Patna')];
      auth.activeInstituteId = 10;
      auth.initialized = true;
    });
    const base = {
      cts_trade_id: 3, reservation_category_id: null, structure_code: 'FS-ELEC', structure_name: 'Electrician fees',
      version_no: 1, effective_from: '2026-04-01', effective_to: null, trade_name: 'Electrician',
      reservation_category_name: null,
    };
    let patchBody: Record<string, unknown> | null = null;
    let headPatchBody: Record<string, unknown> | null = null;
    stubFetch((url, init) => {
      if (url === '/api/masters/normative-fees?state_id=4') {
        return mockResponse(200, {
          normativeFees: [
            {
              id: 1, state_id: 4, trade_type: 'ENGINEERING', base_annual_fee: '12000.00', escalation_pct: '5.00',
              escalation_start_year: 2024, escalation_method: 'SIMPLE', effective_from: '2022-04-01', effective_to: null,
              review_due_year: 2027, source_order_reference: 'DGT-2022',
              yearly: [{ normative_fee_cap_id: 1, fee_year: 2026, annual_fee: '13230.00', confirmation_reference: 'State order' }],
            },
          ],
        });
      }
      if (url === '/api/orgs/1/fee-heads/1' && init?.method === 'PATCH') {
        headPatchBody = JSON.parse(String(init.body));
        return mockResponse(200, { ok: true });
      }
      if (url === '/api/orgs/1/fee-heads?institute_id=10') {
        return mockResponse(200, {
          feeHeads: [{ id: 1, head_code: 'TUITION', head_name: 'Tuition fee', is_refundable: 0, sort_order: 0, status: 'ACTIVE' }],
        });
      }
      if (url === '/api/orgs/1/institutes/10/fee-structures?include_inactive=true') {
        return mockResponse(200, {
          feeStructures: [
            { ...base, id: 8, institute_id: null, status: 'DRAFT', institute_name: null },
            { ...base, id: 9, institute_id: 10, status: 'DRAFT', institute_name: 'Govt ITI Patna' },
          ],
        });
      }
      if (url === '/api/orgs/1/institutes/10/fee-structures/9' && (!init?.method || init.method === 'GET')) {
        return mockResponse(200, {
          feeStructure: {
            ...base, id: 9, institute_id: 10, status: 'DRAFT', institute_name: 'Govt ITI Patna',
            items: [{ id: 1, fee_head_id: 1, course_year: 1, amount: '6000.00', head_code: 'TUITION', head_name: 'Tuition fee', is_refundable: 0 }],
          },
        });
      }
      if (url === '/api/orgs/1/institutes/10/fee-structures/9' && init?.method === 'PATCH') {
        patchBody = JSON.parse(String(init.body));
        return mockResponse(200, { ok: true, feeStructure: { ...base, id: 9, institute_id: 10, status: 'DRAFT', items: [] } });
      }
      if (url === '/api/masters/trades') {
        return mockResponse(200, {
          trades: [{
            id: 3, dgt_trade_code: 'ELEC', name: 'Electrician', name_hi: null, sector: null, trade_type: 'ENGINEERING',
            duration_months: 24, course_years: 2, min_qualification: '10TH', tenth_subject_rule: 'ANY', min_age_years: 14, seats_per_unit: 20,
            curriculum_version: null, nsqf_level: null,
          }],
        });
      }
      if (url === '/api/masters/reservation-categories?state_id=4') return mockResponse(200, { categories: [] });
      throw new Error(`Unexpected ${init?.method ?? 'GET'} ${url}`);
    });

    const wrapper = mount(FeeSetupView, { global: { plugins: [pinia, router] } });
    await flushPromises();

    const buttons = wrapper.findAll('button');
    expect(buttons.some((b) => b.text() === 'Copy to institute')).toBe(true);
    expect(buttons.filter((b) => b.text() === 'Activate')).toHaveLength(1);
    expect(buttons.filter((b) => b.text() === 'Edit')).toHaveLength(1);

    const edit = buttons.find((b) => b.text() === 'Edit');
    await edit!.trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Edit fee structure');
    const editForm = wrapper.findAll('form').find((f) => f.text().includes('Save fee structure'));
    await editForm!.trigger('submit');
    await flushPromises();

    expect(patchBody).not.toBeNull();
    expect(patchBody).toMatchObject({
      cts_trade_id: 3,
      structure_code: 'FS-ELEC',
      structure_name: 'Electrician fees',
      effective_from: '2026-04-01',
      items: [{ fee_head_id: 1, course_year: 1, amount: 6000 }],
    });

    expect(wrapper.text()).toContain('Normative fee caps');
    expect(wrapper.text()).toContain('13230.00');

    expect(headPatchBody).toBeNull();
    expect(wrapper.find('[data-testid="edit-head"]').exists()).toBe(false);
  });

  it('lets an org admin edit a fee head in place', async () => {
    const { pinia, router } = await orgAdminContext();
    let headPatchBody: Record<string, unknown> | null = null;
    stubFetch((url, init) => {
      if (url === '/api/orgs/1/fee-heads?institute_id=10') {
        return mockResponse(200, {
          feeHeads: [{ id: 1, head_code: 'TUITION', head_name: 'Tuition fee', is_refundable: 0, sort_order: 5, status: 'ACTIVE' }],
        });
      }
      if (url === '/api/orgs/1/institutes/10/fee-structures?include_inactive=true') {
        return mockResponse(200, { feeStructures: [] });
      }
      if (url === '/api/masters/normative-fees?state_id=4') return mockResponse(200, { normativeFees: [] });
      if (url === '/api/orgs/1/fee-heads/1' && init?.method === 'PATCH') {
        headPatchBody = JSON.parse(String(init.body));
        return mockResponse(200, { ok: true });
      }
      throw new Error(`Unexpected ${init?.method ?? 'GET'} ${url}`);
    });

    const wrapper = mount(FeeSetupView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('[data-testid="edit-head"]').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Edit fee head');
    await wrapper.find('#fh-name').setValue('Tuition fee updated');
    await wrapper.find('#fh-sort').setValue('7');
    await wrapper.find('[data-testid="fee-head-form"]').trigger('submit');
    await flushPromises();
    expect(headPatchBody).toEqual({
      head_code: 'TUITION',
      head_name: 'Tuition fee updated',
      is_refundable: false,
      sort_order: 7,
    });
    expect(wrapper.text()).toContain('No normative fee caps found.');
  });
});

describe('FeeApprovalsView', () => {
  it('clears the status filter when the user switches tabs', async () => {
    const { pinia, router } = await orgAdminContext();
    const urls: string[] = [];
    stubFetch((url) => {
      urls.push(url);
      if (url === '/api/orgs/1/institutes/10/fee-waivers' || url === '/api/orgs/1/institutes/10/fee-waivers?status=APPROVED') {
        return mockResponse(200, { feeWaivers: [] });
      }
      if (url === '/api/orgs/1/institutes/10/fee-adjustments') {
        return mockResponse(200, { feeAdjustments: [] });
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const wrapper = mount(FeeApprovalsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await chooseSelect(wrapper, '#wv-filter', 'APPROVED');
    await flushPromises();
    expect(urls).toContain('/api/orgs/1/institutes/10/fee-waivers?status=APPROVED');

    const adjustmentsTab = wrapper.findAll('[role="tab"]').find((tab) => tab.text() === 'Adjustments');
    await adjustmentsTab!.trigger('click');
    await flushPromises();
    expect(urls).toContain('/api/orgs/1/institutes/10/fee-adjustments');
    expect(wrapper.text()).not.toContain('Please check the input');
  });
});

describe('FeeAccountsView', () => {
  it('offers only enrollments without a fee account when opening an account', async () => {
    const { pinia, router } = await orgAdminContext();
    const baseEnrollment = {
      institute_id: 10, admission_id: 21, student_id: 5, current_course_year: 1, prn: null,
      enrolled_at: '2026-08-01T00:00:00Z', confirmed_at: null, ended_at: null, ended_reason: null,
      seat_released: 0, transferred_from_enrollment_id: null, student_code: 'STU-1', student_name: 'Asha Kumari',
      application_number: 'APP-1',
    };
    stubFetch((url) => {
      if (url === '/api/orgs/1/institutes/10/fee-accounts') return mockResponse(200, { feeAccounts: [] });
      if (url === '/api/orgs/1/fee-heads?institute_id=10') return mockResponse(200, { feeHeads: [] });
      if (url === '/api/orgs/1/institutes/10/enrollments') {
        return mockResponse(200, {
          enrollments: [
            { ...baseEnrollment, id: 31, status: 'PROVISIONAL', batch_id: 3, batch_code: 'B1', fee_account_id: null },
            { ...baseEnrollment, id: 32, status: 'ACTIVE', batch_id: 3, batch_code: 'B1', fee_account_id: 7 },
          ],
        });
      }
      if (url === '/api/orgs/1/institutes/10/batches') return mockResponse(200, { batches: [] });
      throw new Error(`Unexpected GET ${url}`);
    });

    const wrapper = mount(FeeAccountsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    const openButton = wrapper.findAll('button').find((b) => b.text().includes('Open fee account'));
    await openButton!.trigger('click');
    await flushPromises();
    expect(selectOptions(wrapper, '#fa-enrollment')).toEqual([
      { value: '31', label: 'Asha Kumari (STU-1) — B1' },
    ]);
  });
});

describe('FeeAccountsView settlement', () => {
  const row = {
    id: 7, institute_id: 10, enrollment_id: 32, fee_structure_id: 1, batch_id: 3, academic_session_id: 1, account_status: 'CLOSED', next_due_date: null,
    opening_reason: null, created_at: '2026-08-20T00:00:00Z', enrollment_status: 'WITHDRAWN', current_course_year: 1, prn: null, student_code: 'STU-1',
    student_name: 'Asha Kumari', mobile: '9000000000', batch_code: 'B1', trade_name: 'Electrician', session_label: '2026-28', structure_code: 'ELEC',
    structure_name: 'Fee', structure_version: 1, total_debit: '6000.00', total_credit: '6000.00', balance: '0.00',
  };
  const plan = {
    rule: 'REFUNDABLE_HEADS', blocked_code: null, training_start_date: '2026-09-01', ended_on: '2026-10-05', balance: '0.00', refund_amount: '1000.00',
    due_amount: '0.00', open_refund: null, lines: [{ charge_id: 2, course_year: 1, description: 'Fee', head_code: 'CAU', head_name: 'Caution money', credit_amount: '1000.00' }],
  };

  async function openSettlement(settlement: object) {
    const { pinia, router } = await orgAdminContext();
    const posted: unknown[] = [];
    stubFetch((url, init) => {
      if (url === '/api/orgs/1/institutes/10/fee-accounts') return mockResponse(200, { feeAccounts: [row] });
      if (url === '/api/orgs/1/institutes/10/fee-accounts/7') {
        return mockResponse(200, { account: row, balance: { total_debit: '6000.00', total_credit: '6000.00', balance: '0.00' }, charges: [], ledger: [], payments: [], waivers: [], refunds: [], adjustments: [], reversals: [], dueUpdates: [] });
      }
      if (url === '/api/orgs/1/institutes/10/fee-accounts/7/settlement') {
        if (init?.method !== 'POST') return mockResponse(200, { settlement });
        posted.push(JSON.parse(String(init.body)));
        return mockResponse(201, { feeRefundId: 9, refund_amount: '1000.00', due_amount: '0.00' });
      }
      throw new Error(`Unexpected request ${url}`);
    });
    const wrapper = mount(FeeAccountsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('tbody tr').trigger('click');
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'Check refund')!.trigger('click');
    await flushPromises();
    return { wrapper, posted };
  }

  it('shows the refund first and approves it on confirmation', async () => {
    const { wrapper, posted } = await openSettlement(plan);
    expect(wrapper.text()).toContain('CAU — Caution money');
    expect(wrapper.text()).toContain('To refund: 1000.00');
    expect(posted).toEqual([]);
    const button = wrapper.findAll('button').find((b) => b.text() === 'Settle and approve refund')!;
    await button.element.closest('form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(posted).toEqual([{ refund_method: 'CASH' }]);
    expect(wrapper.text()).toContain('Refund of 1000.00 approved.');
  });

  it('explains why an account cannot be settled', async () => {
    const { wrapper } = await openSettlement({ ...plan, blocked_code: 'OPEN_REFUND_EXISTS' });
    expect(wrapper.text()).toContain('Pay or cancel the open refund of this fee account first');
    expect(wrapper.findAll('button').some((b) => b.text() === 'Settle and approve refund')).toBe(false);
  });
});

describe('FeeCollectionView', () => {
  it('posts a cash payment with an idempotency key and shows the receipt number', async () => {
    const { pinia, router } = await orgAdminContext();
    let paymentBody: Record<string, unknown> | null = null;
    const account = {
      id: 9, institute_id: 10, enrollment_id: 31, fee_structure_id: 1, batch_id: 3, academic_session_id: 1,
      account_status: 'OPEN', next_due_date: null, opening_reason: null, created_at: '2026-08-01T00:00:00Z',
      enrollment_status: 'PROVISIONAL', current_course_year: 1, prn: null, student_code: 'STU-1',
      student_name: 'Asha Kumari', mobile: '9876543210', batch_code: 'B1', trade_name: 'Electrician',
      session_label: '2026-27', structure_code: 'FS-ELEC', structure_name: 'Electrician fees', structure_version: 1,
      total_debit: '6000.00', total_credit: '0.00', balance: '6000.00',
    };
    const drawer = {
      id: 5, institute_id: 10, status: 'OPEN', opened_by: 1, opened_at: '2026-12-22T00:00:00Z',
      opened_by_name: 'Admin One', closed_by_name: null, closed_at: null, opening_balance: '0.00',
      expected_closing_balance: '0.00', actual_closing_balance: null, difference_amount: null, closing_note: null,
      movements: [],
    };
    stubFetch((url, init) => {
      if (url === '/api/orgs/1/institutes/10/cash-drawers/current') return mockResponse(200, { drawer });
      if (url === '/api/orgs/1/institutes/10/cash-drawers') return mockResponse(200, { cashDrawers: [] });
      if (url === '/api/orgs/1/institutes/10/fee-payments' && (!init?.method || init.method === 'GET')) {
        return mockResponse(200, { payments: [] });
      }
      if (url === '/api/orgs/1/institutes/10/fee-receipts') return mockResponse(200, { receipts: [] });
      if (url === '/api/orgs/1/institutes/10/fee-accounts?account_status=OPEN') return mockResponse(200, { feeAccounts: [account] });
      if (url === '/api/orgs/1/institutes/10/fee-payments' && init?.method === 'POST') {
        paymentBody = JSON.parse(String(init.body));
        return mockResponse(201, {
          paymentId: 1,
          paymentNumber: 'PAY-1',
          receiptId: 1,
          receiptNumber: 'RCT-1',
          payment: { id: 1, payment_number: 'PAY-1', student_fee_account_id: 9, amount: '500.00', payment_method: 'CASH', reference_number: null, payer_name: null, payment_date: '2026-12-22T00:00:00Z', status: 'POSTED' },
          receipt: { id: 1, fee_payment_id: 1, receipt_number: 'RCT-1', received_amount: '500.00', payment_method: 'CASH', payment_reference: null, student_name_snapshot: 'Asha Kumari', trade_snapshot: 'Electrician', head_breakup_snapshot: '[]', status: 'ISSUED', print_count: 0, void_reason: null, issued_at: '2026-12-22T00:00:00Z' },
          allocations: [],
        });
      }
      throw new Error(`Unexpected ${init?.method ?? 'GET'} ${url}`);
    });

    const wrapper = mount(FeeCollectionView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    const collect = wrapper.findAll('button').find((b) => b.text().includes('Collect payment'));
    await collect!.trigger('click');
    await flushPromises();
    await chooseSelect(wrapper, '#pay-account', '9');
    await wrapper.find('#pay-amount').setValue('500');
    await wrapper.find('[data-testid="payment-form"]').trigger('submit');
    await flushPromises();

    expect(paymentBody).not.toBeNull();
    expect(paymentBody).toMatchObject({
      student_fee_account_id: 9,
      amount: 500,
      payment_method: 'CASH',
    });
    expect(typeof paymentBody!.idempotency_key).toBe('string');
    expect(String(paymentBody!.idempotency_key).length).toBeGreaterThan(0);
    expect(wrapper.text()).toContain('RCT-1');
  });

  it('shows drawer totals and movements when a drawer row is selected', async () => {
    const { pinia, router } = await orgAdminContext();
    const closedDrawer = {
      id: 4, institute_id: 10, status: 'CLOSED', opened_by: 1, opened_at: '2026-12-20T00:00:00Z',
      opened_by_name: 'Admin One', closed_by_name: 'Admin One', closed_at: '2026-12-20T09:00:00Z',
      opening_balance: '500.00', expected_closing_balance: '1500.00', actual_closing_balance: '1480.00',
      difference_amount: '-20.00', closing_note: 'Short by 20', movements: [],
    };
    stubFetch((url) => {
      if (url === '/api/orgs/1/institutes/10/cash-drawers/current') return mockResponse(200, { drawer: null });
      if (url === '/api/orgs/1/institutes/10/cash-drawers') return mockResponse(200, { cashDrawers: [closedDrawer] });
      if (url === '/api/orgs/1/institutes/10/cash-drawers/4') {
        return mockResponse(200, {
          drawer: closedDrawer,
          movements: [
            { id: 1, movement_type: 'PAYMENT_IN', amount: '1000.00', reason: 'Cash fee', created_by_name: 'Admin One', created_at: '2026-12-20T05:00:00Z' },
            { id: 2, movement_type: 'BANK_DEPOSIT_OUT', amount: '20.00', reason: 'Bank deposit', created_by_name: 'Admin One', created_at: '2026-12-20T06:00:00Z' },
          ],
          summary: {
            opening_balance: '500.00', cash_in: '1000.00', cash_out: '20.00',
            expected_closing_balance: '1480.00', actual_closing_balance: '1480.00', difference_amount: '0.00',
          },
        });
      }
      if (url === '/api/orgs/1/institutes/10/fee-payments') return mockResponse(200, { payments: [] });
      if (url === '/api/orgs/1/institutes/10/fee-receipts') return mockResponse(200, { receipts: [] });
      throw new Error(`Unexpected GET ${url}`);
    });

    const wrapper = mount(FeeCollectionView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    wrapper.findAllComponents(DataTable)[0]!.vm.$emit('row-select', { data: closedDrawer });
    await flushPromises();
    const text = wrapper.text();
    expect(text).toContain('Cash in: 1000.00');
    expect(text).toContain('Cash out: 20.00');
    expect(text).toContain('Bank deposit');
    expect(text).toContain('Cash fee');
  });
});

describe('FeeReportsView', () => {
  it('resets date filters when switching report tabs', async () => {
    const { pinia, router } = await orgAdminContext();
    const urls: string[] = [];
    stubFetch((url) => {
      urls.push(url);
      if (url === '/api/orgs/1/institutes/10/batches') return mockResponse(200, { batches: [] });
      if (url === '/api/masters/academic-sessions') return mockResponse(200, { sessions: [] });
      if (url.startsWith('/api/orgs/1/institutes/10/fee-reports/day-book')) {
        return mockResponse(200, {
          date_from: '2026-12-01', date_to: '2026-12-01', payments: [], refunds: [], collectionsByMode: [], refundsByMode: [],
          totals: { collected: '0.00', refunded: '0.00', net: '0.00' },
        });
      }
      if (url.startsWith('/api/orgs/1/fee-reports/head-wise-collection')) {
        return mockResponse(200, { rows: [], totalCollected: '0.00' });
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const wrapper = mount(FeeReportsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    expect(urls).toContain('/api/orgs/1/institutes/10/fee-reports/day-book');

    await wrapper.find('#db-from').setValue('2026-12-01');
    const dayBookForm = wrapper.findAll('form').find((f) => f.find('#db-from').exists());
    await dayBookForm!.trigger('submit');
    await flushPromises();
    expect(urls).toContain('/api/orgs/1/institutes/10/fee-reports/day-book?date_from=2026-12-01');

    const headTab = wrapper.findAll('[role="tab"]').find((tab) => tab.text() === 'Head-wise collection');
    await headTab!.trigger('click');
    await flushPromises();
    expect(urls).toContain('/api/orgs/1/fee-reports/head-wise-collection?institute_id=10');
  });
});

describe('own requests', () => {
  it('offers approval only for requests made by someone else', async () => {
    const { pinia, router } = await orgAdminContext();
    const waiver = (id: number, requested_by: number) => ({ id, waiver_number: `W${id}`, waiver_type: 'OTHER', amount: '10.00', reason: 'x', status: 'PENDING', requested_by, decided_by: null, student_name: 'S', student_code: 'C' });
    stubFetch(() => mockResponse(200, { feeWaivers: [waiver(1, 1), waiver(2, 5)] }));
    const wrapper = mount(FeeApprovalsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    expect(wrapper.text().match(/Waiting for another person to approve/g)).toHaveLength(1);
    expect(wrapper.findAll('button').filter((b) => b.text() === 'Approve')).toHaveLength(1);
  });
});
