import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import PlatformMastersView from '../src/views/PlatformMastersView.vue';
import type { useAuthStore } from '../src/stores/auth';
import { chooseSelect, createTestContext, mockResponse, selectValue, stubFetch } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const plans = [
  { code: 'BASIC', name: 'Basic', billing_cycle: 'YEARLY', price: '9000.00', currency: 'INR', max_institutes: 1, max_students: 200, max_users: 10, trial_days: 0 },
];

const trades = [
  { id: 1, dgt_trade_code: 'ELEC', name: 'Electrician', name_hi: null, sector: 'Electrical', trade_type: 'ENGINEERING', duration_months: 24, course_years: 2, min_qualification: '10TH', tenth_subject_rule: 'SCIENCE_MATHS_OR_VOCATIONAL', min_age_years: 14, seats_per_unit: 20, curriculum_version: null, nsqf_level: 4 },
];

const sessions = [{ id: 5, session_year: 2026, session_code: 'S26', label: '2026-27' }];

const intakes = [
  {
    id: 8, academic_session_id: 5, session_label: '2026-27', training_pattern: 'REGULAR',
    admission_start_date: '2026-06-01', admission_end_date: '2026-07-31', training_start_date: '2026-08-01',
    training_period_end_date: '2027-07-31', age_cutoff_date: '2026-08-17', prn_cutoff_date: '2026-09-30',
    status: 'ACTIVE', source_order_reference: 'DGT/2026/12',
  },
];

function platformAdmin() {
  return (auth: ReturnType<typeof useAuthStore>): void => {
    auth.user = { id: 1, name: 'Platform', userType: 'PLATFORM' };
    auth.memberships = [];
  };
}

function stubMasters(extra: (url: string) => Response | null = () => null) {
  return stubFetch((url) => {
    const custom = extra(url);
    if (custom) return custom;
    if (url === '/api/platform/plans') return mockResponse(200, { plans });
    if (url === '/api/masters/trades') return mockResponse(200, { trades });
    if (url === '/api/masters/academic-sessions') return mockResponse(200, { sessions });
    if (url === '/api/masters/intakes') return mockResponse(200, { intakes });
    throw new Error(`Unexpected ${url}`);
  });
}

const examCycles = [
  {
    id: 3, code: 'AITT-2026-07-MAINS', name: 'AITT Mains 2026', cycle_type: 'MAINS', training_pattern: 'ALL',
    eligibility_entry_start: '2026-04-01', eligibility_entry_end: '2026-04-30', exam_start_date: '2026-07-06',
    exam_end_date: '2026-07-20', min_attendance_pct: '80.00', min_makeup_attendance_pct: null, min_fa_pct: '60.00',
    fa_max_marks: null, cbt_fee_required: 1, cbt_fee_per_trainee: '213.00', practical_fee_required: 1,
    source_order_reference: 'DGT-15013/2026',
  },
];

/** Every masters list plus a place to answer writes; unexpected calls fail the test. */
function stubAll(extra: (url: string, init?: RequestInit) => Response | null = () => null) {
  return stubFetch((url, init) => {
    const custom = extra(url, init);
    if (custom) return custom;
    if (url === '/api/platform/plans') return mockResponse(200, { plans });
    if (url === '/api/masters/trades') return mockResponse(200, { trades });
    if (url === '/api/masters/academic-sessions') return mockResponse(200, { sessions });
    if (url === '/api/masters/intakes') return mockResponse(200, { intakes });
    if (url === '/api/masters/exam-cycles') return mockResponse(200, { examCycles });
    throw new Error(`Unexpected ${url}`);
  });
}

describe('PlatformMastersView', () => {
  it('shows plans, intakes and the exam cycles on demand', async () => {
    const { pinia, router } = await createTestContext('/platform/masters', platformAdmin());
    stubMasters((url) => {
      if (url === '/api/masters/exam-cycles') {
        return mockResponse(200, {
          examCycles: [
            {
              id: 3, code: 'AITT-2026-07-MAINS', name: 'AITT Mains 2026', cycle_type: 'MAINS', training_pattern: 'ALL',
              eligibility_entry_start: '2026-04-01', eligibility_entry_end: '2026-04-30', exam_start_date: '2026-07-06',
              exam_end_date: '2026-07-20', min_attendance_pct: '80.00', min_fa_pct: '60.00', cbt_fee_per_trainee: '213.00',
              source_order_reference: 'DGT-15013/2026',
            },
          ],
        });
      }
      return null;
    });

    const wrapper = mount(PlatformMastersView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    expect(wrapper.find('[data-testid="master-plans"]').text()).toContain('BASIC');

    await wrapper.find('[data-testid="tab-sessions"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="master-intakes"]').text()).toContain('2026-27');

    await wrapper.find('[data-testid="tab-exam-cycles"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="master-exam-cycles"]').text()).toContain('AITT-2026-07-MAINS');
  });

  it('opens the subjects of a trade', async () => {
    const { pinia, router } = await createTestContext('/platform/masters', platformAdmin());
    stubMasters((url) => {
      if (url === '/api/masters/trade-subjects?trade_id=1') {
        return mockResponse(200, {
          subjects: [
            { id: 11, cts_trade_id: 1, trade_name: 'Electrician', course_year: 1, subject_code: 'TT1', name: 'Trade Theory 1', assessment_type: 'TRADE_THEORY', max_marks: 100, pass_marks: 33, status: 'ACTIVE' },
          ],
        });
      }
      return null;
    });

    const wrapper = mount(PlatformMastersView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('[data-testid="tab-trades"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="master-trades"] button').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="master-subjects"]').text()).toContain('Trade Theory 1');
  });

  it('hides the masters from people who are not platform administrators', async () => {
    const { pinia, router } = await createTestContext('/platform/masters', (auth) => {
      auth.user = { id: 2, name: 'Staff', userType: 'STAFF' };
    });
    stubFetch(() => {
      throw new Error('The page must not call the API for a staff user');
    });

    const wrapper = mount(PlatformMastersView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    expect(wrapper.find('[data-testid="master-tabs"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('Only platform administrators can see this page.');
  });

  it('adds a trade from the form and reloads the list', async () => {
    const { pinia, router } = await createTestContext('/platform/masters', platformAdmin());
    const writes: { url: string; body: unknown }[] = [];
    stubAll((url, init) => {
      if (url === '/api/platform/trades' && init?.method === 'POST') {
        writes.push({ url, body: JSON.parse(String(init.body)) });
        return mockResponse(201, { tradeId: 9 });
      }
      return null;
    });

    const wrapper = mount(PlatformMastersView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('[data-testid="tab-trades"]').trigger('click');
    await wrapper.find('[data-testid="add-trade"]').trigger('click');

    await wrapper.find('[data-testid="mf-dgt_trade_code"]').setValue('FIT');
    await wrapper.find('[data-testid="mf-name"]').setValue('Fitter');
    await chooseSelect(wrapper, '[data-testid="mf-trade_type"]', 'ENGINEERING');
    await chooseSelect(wrapper, '[data-testid="mf-duration_months"]', '24');
    await chooseSelect(wrapper, '[data-testid="mf-min_qualification"]', '10TH');
    await chooseSelect(wrapper, '[data-testid="mf-tenth_subject_rule"]', 'SCIENCE_MATHS_OR_VOCATIONAL');
    await wrapper.find('[data-testid="mf-seats_per_unit"]').setValue('20');
    await wrapper.find('[data-testid="master-form"] form').trigger('submit');
    await flushPromises();

    expect(writes).toHaveLength(1);
    expect(writes[0]!.body).toMatchObject({
      dgt_trade_code: 'FIT', name: 'Fitter', trade_type: 'ENGINEERING', duration_months: 24,
      min_qualification: '10TH', tenth_subject_rule: 'SCIENCE_MATHS_OR_VOCATIONAL', min_age_years: 14, seats_per_unit: 20, nsqf_level: null, sector: null,
    });
    expect(wrapper.text()).toContain('Saved.');
    expect(wrapper.find('[data-testid="master-form"]').exists()).toBe(false);
  });

  it('asks for required fields before it saves', async () => {
    const { pinia, router } = await createTestContext('/platform/masters', platformAdmin());
    stubAll();

    const wrapper = mount(PlatformMastersView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('[data-testid="tab-trades"]').trigger('click');
    await wrapper.find('[data-testid="add-trade"]').trigger('click');
    await wrapper.find('[data-testid="master-form"] form').trigger('submit');
    await flushPromises();

    expect(wrapper.find('[data-testid="master-form"]').text()).toContain('Enter Trade code.');
  });

  it('changes an exam cycle with the values already in the row', async () => {
    const { pinia, router } = await createTestContext('/platform/masters', platformAdmin());
    const writes: { url: string; body: Record<string, unknown> }[] = [];
    stubAll((url, init) => {
      if (url === '/api/platform/exam-cycles/3' && init?.method === 'PATCH') {
        writes.push({ url, body: JSON.parse(String(init.body)) });
        return mockResponse(200, { ok: true });
      }
      return null;
    });

    const wrapper = mount(PlatformMastersView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('[data-testid="tab-exam-cycles"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="edit-cycle-3"]').trigger('click');
    expect((wrapper.find('[data-testid="mf-code"]').element as HTMLInputElement).value).toBe('AITT-2026-07-MAINS');
    expect(selectValue(wrapper, '[data-testid="mf-training_pattern"]')).toBe('ALL');

    await wrapper.find('[data-testid="mf-min_fa_pct"]').setValue('65');
    await wrapper.find('[data-testid="master-form"] form').trigger('submit');
    await flushPromises();

    expect(writes).toHaveLength(1);
    expect(writes[0]!.body).toMatchObject({ min_fa_pct: 65, min_attendance_pct: 80, cbt_fee_required: true, source_order_reference: 'DGT-15013/2026' });
    expect(wrapper.text()).toContain('Saved.');
  });

  it('creates and updates a plan from the plans tab', async () => {
    const { pinia, router } = await createTestContext('/platform/masters', platformAdmin());
    const writes: { url: string; method: string; body: Record<string, unknown> }[] = [];
    const managed = [
      {
        id: 4, code: 'PRO', name: 'Pro', billing_cycle: 'MONTHLY', price: '1500.00', currency: 'INR',
        max_institutes: 5, max_students: 1000, max_users: 50, trial_days: 14, is_public: 1, status: 'ACTIVE', features: [],
      },
    ];
    stubAll((url, init) => {
      if (url === '/api/platform/plans/manage') return mockResponse(200, { plans: managed });
      if (url === '/api/platform/plans' && init?.method === 'POST') {
        writes.push({ url, method: 'POST', body: JSON.parse(String(init.body)) });
        return mockResponse(201, { planId: 5 });
      }
      if (url === '/api/platform/plans/4' && init?.method === 'PATCH') {
        writes.push({ url, method: 'PATCH', body: JSON.parse(String(init.body)) });
        return mockResponse(200, { ok: true });
      }
      return null;
    });

    const wrapper = mount(PlatformMastersView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('[data-testid="load-managed-plans"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="edit-plan-4"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="master-form"]').text()).toContain('Edit plan');
    expect((wrapper.find('[data-testid="mf-code"]').element as HTMLInputElement).value).toBe('PRO');
    await wrapper.find('[data-testid="mf-name"]').setValue('Pro Plus');
    await wrapper.find('[data-testid="mf-price"]').setValue('2000');
    await wrapper.find('[data-testid="master-form"] form').trigger('submit');
    await flushPromises();
    expect(writes[0]).toEqual({
      url: '/api/platform/plans/4',
      method: 'PATCH',
      body: {
        name: 'Pro Plus',
        billing_cycle: 'MONTHLY',
        price: 2000,
        currency: 'INR',
        max_institutes: 5,
        max_students: 1000,
        max_users: 50,
        trial_days: 14,
        is_public: true,
        status: 'ACTIVE',
        features: [],
      },
    });

    await wrapper.find('[data-testid="add-plan"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="mf-code"]').setValue('starter');
    await wrapper.find('[data-testid="mf-name"]').setValue('Starter');
    await wrapper.find('[data-testid="mf-price"]').setValue('500');
    await wrapper.find('[data-testid="add-plan-feature"]').trigger('click');
    await wrapper.find('#pf-code-0').setValue('reports');
    await wrapper.find('#pf-limit-0').setValue('5');
    await wrapper.find('[data-testid="master-form"] form').trigger('submit');
    await flushPromises();
    expect(writes[1]).toEqual({
      url: '/api/platform/plans',
      method: 'POST',
      body: {
        code: 'STARTER',
        name: 'Starter',
        billing_cycle: 'YEARLY',
        price: 500,
        currency: 'INR',
        max_institutes: null,
        max_students: null,
        max_users: null,
        trial_days: 0,
        is_public: true,
        status: 'ACTIVE',
        features: [{ feature_code: 'reports', is_enabled: true, limit_value: 5 }],
      },
    });
  });

  it('creates a normative fee cap and saves a confirmed yearly fee', async () => {
    const { pinia, router } = await createTestContext('/platform/masters', platformAdmin());
    const writes: { url: string; method: string; body: Record<string, unknown> }[] = [];
    const caps = [
      {
        id: 9, state_id: 4, trade_type: 'NON_ENGINEERING', base_annual_fee: '15000.00', escalation_pct: '0.00',
        escalation_start_year: 2025, escalation_method: 'COMPOUND', effective_from: '2026-04-01', effective_to: null,
        review_due_year: null, source_order_reference: 'DGT/2026/5', yearly: [],
      },
    ];
    stubAll((url, init) => {
      if (url === '/api/masters/states') return mockResponse(200, { states: [{ id: 4, code: 'BR', name: 'Bihar' }] });
      if (url === '/api/platform/normative-fees' && (!init?.method || init.method === 'GET')) {
        return mockResponse(200, { caps });
      }
      if (url === '/api/platform/normative-fees' && init?.method === 'POST') {
        writes.push({ url, method: 'POST', body: JSON.parse(String(init.body)) });
        return mockResponse(201, { capId: 9 });
      }
      if (url === '/api/platform/normative-fees/9/yearly/2026' && init?.method === 'PUT') {
        writes.push({ url, method: 'PUT', body: JSON.parse(String(init.body)) });
        return mockResponse(200, { ok: true });
      }
      return null;
    });

    const wrapper = mount(PlatformMastersView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('[data-testid="tab-normative-fees"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="master-normative-fees"]').text()).toContain('15000.00');

    await wrapper.find('[data-testid="add-normative-cap"]').trigger('click');
    await flushPromises();
    await chooseSelect(wrapper, '[data-testid="mf-state_id"]', '4');
    await chooseSelect(wrapper, '[data-testid="mf-trade_type"]', 'NON_ENGINEERING');
    await wrapper.find('[data-testid="mf-base_annual_fee"]').setValue('15000');
    await wrapper.find('[data-testid="mf-escalation_start_year"]').setValue('2025');
    await chooseSelect(wrapper, '[data-testid="mf-escalation_method"]', 'COMPOUND');
    await wrapper.find('[data-testid="mf-effective_from"]').setValue('2026-04-01');
    await wrapper.find('[data-testid="mf-source_order_reference"]').setValue('DGT/2026/5');
    await wrapper.find('[data-testid="master-form"] form').trigger('submit');
    await flushPromises();

    expect(writes[0]).toEqual({
      url: '/api/platform/normative-fees',
      method: 'POST',
      body: {
        state_id: 4,
        trade_type: 'NON_ENGINEERING',
        base_annual_fee: 15000,
        escalation_pct: 0,
        escalation_start_year: 2025,
        escalation_method: 'COMPOUND',
        effective_from: '2026-04-01',
        effective_to: null,
        review_due_year: null,
        source_order_reference: 'DGT/2026/5',
      },
    });

    await chooseSelect(wrapper, '#ny-cap', '9');
    await wrapper.find('#ny-year').setValue('2026');
    await wrapper.find('#ny-amount').setValue('16000');
    await wrapper.find('#ny-ref').setValue('State order 12');
    await wrapper.find('[data-testid="normative-yearly-form"]').trigger('submit');
    await flushPromises();
    expect(writes[1]).toEqual({
      url: '/api/platform/normative-fees/9/yearly/2026',
      method: 'PUT',
      body: { fee_year: 2026, annual_fee: 16000, confirmation_reference: 'State order 12' },
    });
    expect(wrapper.text()).toContain('Yearly fee saved.');
  });

  it('edits an intake and shows its date history', async () => {
    const { pinia, router } = await createTestContext('/platform/masters', platformAdmin());
    const writes: { url: string; body: Record<string, unknown> }[] = [];
    stubAll((url, init) => {
      if (url === '/api/platform/intakes/8' && init?.method === 'PATCH') {
        writes.push({ url, body: JSON.parse(String(init.body)) });
        return mockResponse(200, { ok: true });
      }
      if (url === '/api/platform/intakes/8/history') {
        return mockResponse(200, {
          history: [
            {
              id: 1, academic_intake_id: 8, field_name: 'admission_end_date', old_value: '2026-07-31', new_value: '2026-08-15',
              source_order_reference: 'DGT/2026/12', change_reason: 'DGT extension order', changed_by: 1, changed_at: '2026-08-01T00:00:00Z',
            },
          ],
        });
      }
      return null;
    });

    const wrapper = mount(PlatformMastersView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('[data-testid="tab-sessions"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="edit-intake-8"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="master-form"]').text()).toContain('Edit intake');
    expect(selectValue(wrapper, '[data-testid="mf-academic_session_id"]')).toBe('5');
    await wrapper.find('[data-testid="mf-admission_end_date"]').setValue('2026-08-15');
    await wrapper.find('[data-testid="mf-change_reason"]').setValue('DGT extension order');
    await wrapper.find('[data-testid="master-form"] form').trigger('submit');
    await flushPromises();

    expect(writes).toHaveLength(1);
    expect(writes[0]!.body).toMatchObject({
      academic_session_id: 5,
      training_pattern: 'REGULAR',
      admission_start_date: '2026-06-01',
      admission_end_date: '2026-08-15',
      training_start_date: '2026-08-01',
      training_period_end_date: '2027-07-31',
      status: 'ACTIVE',
      source_order_reference: 'DGT/2026/12',
      change_reason: 'DGT extension order',
    });
    expect(writes[0]!.body).not.toHaveProperty('expected_exam_period');
    expect(writes[0]!.body).not.toHaveProperty('verification_start_date');

    await wrapper.find('[data-testid="history-intake-8"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="intake-history"]').text()).toContain('DGT extension order');
    expect(wrapper.find('[data-testid="intake-history"]').text()).toContain('2026-08-15');
  });
});
