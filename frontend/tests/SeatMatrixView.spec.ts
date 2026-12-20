import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import SeatMatrixView from '../src/views/SeatMatrixView.vue';
import { clearToken } from '../src/auth/token';
import { createTestContext, membership, mockResponse, stubFetch } from './helpers';

afterEach(() => {
  clearToken();
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const tradeUnits = [
  {
    id: 41, cts_trade_id: 1, trade_name: 'Electrician', trade_type: 'ENGINEERING', duration_months: 24,
    shift_id: 31, shift_name: 'Shift 1', sidh_shift_no: 1, unit_no: 1, itsu_code: null,
    affiliation_body: 'NCVT', training_mode: 'REGULAR', affiliation_order_ref: null, affiliated_from: null,
    affiliated_to: null, sanctioned_seats: 20, status: 'ACTIVE',
  },
  {
    id: 42, cts_trade_id: 1, trade_name: 'Electrician', trade_type: 'ENGINEERING', duration_months: 24,
    shift_id: 31, shift_name: 'Shift 1', sidh_shift_no: 1, unit_no: 2, itsu_code: null,
    affiliation_body: 'NCVT', training_mode: 'REGULAR', affiliation_order_ref: null, affiliated_from: null,
    affiliated_to: null, sanctioned_seats: 16, status: 'ACTIVE',
  },
];

const sessions = [
  { id: 7, session_year: 2026, session_code: 'S26', label: '2026-27' },
  { id: 6, session_year: 2025, session_code: 'S25', label: '2025-26' },
];

async function setup() {
  return createTestContext('/seat-matrix', (auth) => {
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
        id: 10, official_name: 'Govt ITI Patna', short_name: null, mis_code: 'GR10000032', ownership: 'GOVT',
        village_city: 'Patna', district_id: 26, state_id: 4, status: 'ACTIVE', affiliation_valid_until: null,
      },
    ];
    auth.initialized = true;
  });
}

function baseFetch(putHandler?: (url: string, init?: RequestInit) => Response | undefined) {
  return stubFetch((url, init) => {
    if (init?.method === 'PUT' && putHandler) {
      const response = putHandler(url, init);
      if (response) return response;
    }
    if (url === '/api/orgs/1/institutes/10/trade-units') return mockResponse(200, { tradeUnits });
    if (url === '/api/masters/academic-sessions') return mockResponse(200, { sessions });
    if (url === '/api/orgs/1/institutes/10/seat-matrix?session_id=7') {
      return mockResponse(200, {
        seatMatrix: [
          {
            id: 1, trade_unit_id: 41, academic_session_id: 7, seats_in_matrix: 18, mapped_instructors: 2,
            source: 'MANUAL_ENTRY', captured_at: '2026-06-01T10:00:00.000Z', trade_name: 'Electrician',
            unit_no: 1, sidh_shift_no: 1, sanctioned_seats: 20, shift_name: 'Shift 1',
          },
        ],
      });
    }
    throw new Error(`Unexpected request ${init?.method ?? 'GET'} ${url}`);
  });
}

describe('SeatMatrixView', () => {
  it('shows the saved seats of the newest session and the total', async () => {
    const { pinia, router } = await setup();
    baseFetch();

    const wrapper = mount(SeatMatrixView, { global: { plugins: [pinia, router] } });
    await flushPromises();

    expect((wrapper.find('[data-testid="seat-matrix-session"]').element as HTMLSelectElement).value).toBe('7');
    expect((wrapper.find('[data-testid="seat-seats-41"]').element as HTMLInputElement).value).toBe('18');
    expect((wrapper.find('[data-testid="seat-instructors-41"]').element as HTMLInputElement).value).toBe('2');
    // Unit 42 has no saved row yet.
    expect((wrapper.find('[data-testid="seat-seats-42"]').element as HTMLInputElement).value).toBe('');
    expect(wrapper.text()).toContain('Total seats in the matrix: 18');
  });

  it('saves every trade unit of the session', async () => {
    const { pinia, router } = await setup();
    let body: Record<string, unknown> | null = null;
    baseFetch((url, init) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(url).toBe('/api/orgs/1/institutes/10/seat-matrix');
      return mockResponse(200, { ok: true, saved: 2 });
    });

    const wrapper = mount(SeatMatrixView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('[data-testid="seat-seats-42"]').setValue('16');
    await wrapper.find('[data-testid="seat-instructors-42"]').setValue('1');
    await wrapper.find('[data-testid="seat-matrix-save"]').trigger('click');
    await flushPromises();

    expect(body).toMatchObject({
      academic_session_id: 7,
      rows: [
        { trade_unit_id: 41, seats_in_matrix: 18, mapped_instructors: 2 },
        { trade_unit_id: 42, seats_in_matrix: 16, mapped_instructors: 1 },
      ],
    });
    expect(wrapper.text()).toContain('Seat matrix saved.');
  });

  it('blocks seats above the sanctioned seats and seats without an instructor', async () => {
    const { pinia, router } = await setup();
    const fetchMock = baseFetch(() => {
      throw new Error('The page must not save a matrix that breaks the rules');
    });

    const wrapper = mount(SeatMatrixView, { global: { plugins: [pinia, router] } });
    await flushPromises();

    await wrapper.find('[data-testid="seat-seats-42"]').setValue('17');
    await flushPromises();
    expect(wrapper.find('[data-testid="seat-rule-warning"]').text()).toContain('must be 0 to 16');
    expect(wrapper.find('[data-testid="seat-matrix-save"]').attributes('disabled')).toBeDefined();

    await wrapper.find('[data-testid="seat-seats-42"]').setValue('10');
    await flushPromises();
    expect(wrapper.find('[data-testid="seat-rule-warning"]').text()).toContain('needs at least one approved instructor');
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  });
});
