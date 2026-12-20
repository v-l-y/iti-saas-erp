import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import PlatformMastersView from '../src/views/PlatformMastersView.vue';
import type { useAuthStore } from '../src/stores/auth';
import { createTestContext, mockResponse, stubFetch } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const plans = [
  { code: 'BASIC', name: 'Basic', billing_cycle: 'YEARLY', price: '9000.00', currency: 'INR', max_institutes: 1, max_students: 200, max_users: 10, trial_days: 0 },
];

const trades = [
  { id: 1, dgt_trade_code: 'ELEC', name: 'Electrician', name_hi: null, sector: 'Electrical', trade_type: 'ENGINEERING', duration_months: 24, course_years: 2, min_qualification: '10TH', min_age_years: 14, seats_per_unit: 20, curriculum_version: null, nsqf_level: 4 },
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
    await wrapper.find('[data-testid="mf-trade_type"]').setValue('ENGINEERING');
    await wrapper.find('[data-testid="mf-duration_months"]').setValue('24');
    await wrapper.find('[data-testid="mf-min_qualification"]').setValue('10TH');
    await wrapper.find('[data-testid="mf-seats_per_unit"]').setValue('20');
    await wrapper.find('[data-testid="master-form"] form').trigger('submit');
    await flushPromises();

    expect(writes).toHaveLength(1);
    expect(writes[0]!.body).toMatchObject({
      dgt_trade_code: 'FIT', name: 'Fitter', trade_type: 'ENGINEERING', duration_months: 24,
      min_qualification: '10TH', min_age_years: 14, seats_per_unit: 20, nsqf_level: null, sector: null,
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
    expect((wrapper.find('[data-testid="mf-training_pattern"]').element as HTMLSelectElement).value).toBe('ALL');

    await wrapper.find('[data-testid="mf-min_fa_pct"]').setValue('65');
    await wrapper.find('[data-testid="master-form"] form').trigger('submit');
    await flushPromises();

    expect(writes).toHaveLength(1);
    expect(writes[0]!.body).toMatchObject({ min_fa_pct: 65, min_attendance_pct: 80, cbt_fee_required: true, source_order_reference: 'DGT-15013/2026' });
    expect(wrapper.text()).toContain('Saved.');
  });
});
