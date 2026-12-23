import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import TradeUnitsView from '../src/views/TradeUnitsView.vue';
import { clearToken } from '../src/auth/token';
import { chooseSelect, createTestContext, membership, mockResponse, stubFetch } from './helpers';

afterEach(() => {
  clearToken();
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const trades = [
  {
    id: 1,
    dgt_trade_code: 'ELEC',
    name: 'Electrician',
    name_hi: 'इलेक्ट्रीशियन',
    sector: null,
    trade_type: 'ENGINEERING',
    duration_months: 24,
    course_years: 2,
    min_qualification: '10TH',
    tenth_subject_rule: 'ANY',
    min_age_years: 14,
    seats_per_unit: 20,
    curriculum_version: null,
    nsqf_level: null,
  },
  {
    id: 2,
    dgt_trade_code: 'SEW6',
    name: 'Sewing Technology',
    name_hi: null,
    sector: null,
    trade_type: 'NON_ENGINEERING',
    duration_months: 6,
    course_years: 1,
    min_qualification: '8TH',
    tenth_subject_rule: 'ANY',
    min_age_years: 14,
    seats_per_unit: 20,
    curriculum_version: null,
    nsqf_level: null,
  },
];

const shifts = [
  {
    id: 31,
    organization_id: 1,
    institute_id: 10,
    code: 'S1',
    name: 'Shift 1',
    start_time: '09:00:00',
    end_time: '17:00:00',
  },
];

async function setup() {
  const ctx = await createTestContext('/trade-units', (auth) => {
    auth.user = { id: 1, name: 'Org Admin', userType: 'STAFF' };
    auth.memberships = [
      membership({
        membershipId: 1,
        organization: { id: 1, name: 'Shiksha Society', status: 'ACTIVE' },
        role: { code: 'ORG_ADMIN', name: 'Organization administrator' },
      }),
    ];
    auth.activeOrgId = 1;
    auth.activeInstituteId = 10;
    auth.institutes = [
      {
        id: 10,
        official_name: 'Govt ITI Patna',
        short_name: null,
        mis_code: 'GR10000032',
        ownership: 'GOVT',
        village_city: 'Patna',
        district_id: 26,
        state_id: 4,
        status: 'ACTIVE',
        affiliation_valid_until: null,
      },
    ];
    auth.initialized = true;
  });
  return ctx;
}

function baseFetch(postHandler?: (url: string, init?: RequestInit) => Response | undefined) {
  return stubFetch((url, init) => {
    if (init?.method === 'POST' && postHandler) {
      const response = postHandler(url, init);
      if (response) return response;
    }
    if (url === '/api/orgs/1/institutes/10/trade-units') {
      return mockResponse(200, { tradeUnits: [] });
    }
    if (url === '/api/orgs/1/institutes/10/shifts') {
      return mockResponse(200, { shifts });
    }
    if (url === '/api/masters/trades') {
      return mockResponse(200, { trades });
    }
    throw new Error(`Unexpected request ${init?.method ?? 'GET'} ${url}`);
  });
}

describe('TradeUnitsView', () => {
  it('shows the SIDH rule hints and blocks invalid combinations before calling the API', async () => {
    const { pinia, router } = await setup();
    baseFetch();

    const wrapper = mount(TradeUnitsView, { global: { plugins: [pinia, router] } });
    await flushPromises();

    await wrapper.findAll('button').find((b) => b.text() === 'Add trade unit')!.trigger('click');
    expect(wrapper.find('[data-testid="sidh-rules"]').text()).toContain('Third shift (SIDH shift 3 or 8) is allowed only in DST mode');
    expect(wrapper.find('[data-testid="sidh-rules"]').text()).toContain('Shifts 6, 7 and 8 are allowed only for 6-month trades');

    // Default trade is Electrician (24 months); choose SIDH shift 8 in REGULAR mode.
    await chooseSelect(wrapper, '#tu-sidh-shift', '8');
    let warning = wrapper.find('[data-testid="rule-warning"]').text();
    expect(warning).toContain('Third shift (SIDH shift 3 or 8) is allowed only in DST mode.');
    expect(warning).toContain('SIDH shifts 6, 7 and 8 are only for 6-month trades (session II).');
    expect(wrapper.find('button[type="submit"]').attributes('disabled')).toBeDefined();

    // Switch to DST: only the 6-month trade rule remains.
    await chooseSelect(wrapper, '#tu-training-mode', 'DST');
    warning = wrapper.find('[data-testid="rule-warning"]').text();
    expect(warning).not.toContain('Third shift');
    expect(warning).toContain('SIDH shifts 6, 7 and 8 are only for 6-month trades');

    // A 6-month trade in DST mode with SIDH shift 8 is valid.
    await chooseSelect(wrapper, '#tu-trade', '2');
    expect(wrapper.find('[data-testid="rule-warning"]').exists()).toBe(false);
    expect(wrapper.find('button[type="submit"]').attributes('disabled')).toBeUndefined();
  });

  it('creates a trade unit with the selected values', async () => {
    const { pinia, router } = await setup();
    const fetchMock = baseFetch((_url, init) => {
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        cts_trade_id: 2,
        shift_id: 31,
        sidh_shift_no: 8,
        unit_no: 1,
        itsu_code: null,
        affiliation_body: 'NCVT',
        training_mode: 'DST',
        sanctioned_seats: 20,
      });
      return mockResponse(201, { tradeUnitId: 5 });
    });

    const wrapper = mount(TradeUnitsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'Add trade unit')!.trigger('click');
    await chooseSelect(wrapper, '#tu-trade', '2');
    await chooseSelect(wrapper, '#tu-sidh-shift', '8');
    await chooseSelect(wrapper, '#tu-training-mode', 'DST');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(post).toBeDefined();
    expect(String(post![0])).toBe('/api/orgs/1/institutes/10/trade-units');
    expect(wrapper.text()).toContain('Trade unit added.');
    expect(wrapper.find('#tu-trade').exists()).toBe(false);
  });

  it('shows a plain message and the key when the API rejects a duplicate trade unit', async () => {
    const { pinia, router } = await setup();
    baseFetch((_url, init) => {
      if (init?.method === 'POST') {
        return mockResponse(409, {
          error: {
            code: 'DUPLICATE',
            message: 'A record with these details already exists',
            details: { key: 'uq_trade_unit' },
          },
        });
      }
      return undefined;
    });

    const wrapper = mount(TradeUnitsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'Add trade unit')!.trigger('click');
    await chooseSelect(wrapper, '#tu-sidh-shift', '1');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const alert = wrapper.find('[data-testid="form-error"]');
    expect(alert.text()).toContain('This trade unit already exists for this trade, shift and unit number');
    expect(alert.text()).toContain('DUPLICATE (HTTP 409)');
    expect(alert.text()).toContain('key: uq_trade_unit');
  });
});
