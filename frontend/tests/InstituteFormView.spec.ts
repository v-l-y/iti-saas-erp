import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import InstituteFormView from '../src/views/InstituteFormView.vue';
import { clearToken } from '../src/auth/token';
import { chooseSelect, createTestContext, membership, mockResponse, selectDisabled, stubFetch } from './helpers';

afterEach(() => {
  clearToken();
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function setup() {
  return createTestContext('/institutes/new', (auth) => {
    auth.user = { id: 1, name: 'Org Admin', userType: 'STAFF' };
    auth.memberships = [
      membership({
        membershipId: 1,
        organization: { id: 1, name: 'Shiksha Society', status: 'ACTIVE' },
        role: { code: 'ORG_ADMIN', name: 'Organization administrator' },
      }),
    ];
    auth.activeOrgId = 1;
    auth.institutes = [];
    auth.initialized = true;
  });
}

async function fillRequired(wrapper: Awaited<ReturnType<typeof mount>>) {
  await wrapper.find('#inst-official-name').setValue('Govt ITI New Patna');
  await wrapper.find('#inst-mis-code').setValue('GR10000099');
  await wrapper.find('#inst-address').setValue('Main Road, Patna');
  await wrapper.find('#inst-village-city').setValue('Patna');
  await chooseSelect(wrapper, '[data-testid="inst-state"]', '4');
  await flushPromises();
  await chooseSelect(wrapper, '[data-testid="inst-district"]', '26');
  await wrapper.find('#inst-pin').setValue('800001');
}

describe('InstituteFormView', () => {
  it('loads districts from the selected state and creates an institute', async () => {
    const { pinia, router } = await setup();
    const fetchMock = stubFetch((url, init) => {
      if (url === '/api/masters/states') {
        return mockResponse(200, { states: [{ id: 4, code: 'BR', name: 'Bihar' }] });
      }
      if (url === '/api/masters/districts?state_id=4') {
        return mockResponse(200, { districts: [{ id: 26, state_id: 4, name: 'Patna' }] });
      }
      if (url === '/api/orgs/1/institutes' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body).toMatchObject({
          official_name: 'Govt ITI New Patna',
          mis_code: 'GR10000099',
          ownership: 'GOVT',
          address_line: 'Main Road, Patna',
          village_city: 'Patna',
          state_id: 4,
          district_id: 26,
          pin_code: '800001',
        });
        expect(body).not.toHaveProperty('status');
        return mockResponse(201, { instituteId: 11 });
      }
      throw new Error(`Unexpected request ${init?.method ?? 'GET'} ${url}`);
    });

    const wrapper = mount(InstituteFormView, { global: { plugins: [pinia, router] } });
    await flushPromises();

    // District is disabled until a state is picked.
    expect(selectDisabled(wrapper, '[data-testid="inst-district"]')).toBe(true);
    await fillRequired(wrapper);
    expect(wrapper.find('[data-testid="inst-district"]').text()).toContain('Patna');

    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(router.currentRoute.value.path).toBe('/institutes');
    expect(router.currentRoute.value.query.created).toBe('1');
    expect(fetchMock.mock.calls.some(([url, init]) => String(url) === '/api/orgs/1/institutes' && init?.method === 'POST')).toBe(true);
  });

  it('shows the duplicate MIS code message from the API and stays on the form', async () => {
    const { pinia, router } = await setup();
    let posts = 0;
    stubFetch((url, init) => {
      if (url === '/api/masters/states') {
        return mockResponse(200, { states: [{ id: 4, code: 'BR', name: 'Bihar' }] });
      }
      if (url === '/api/masters/districts?state_id=4') {
        return mockResponse(200, { districts: [{ id: 26, state_id: 4, name: 'Patna' }] });
      }
      if (url === '/api/orgs/1/institutes' && init?.method === 'POST') {
        posts += 1;
        if (posts === 1) {
          return mockResponse(409, {
            error: {
              code: 'DUPLICATE',
              message: 'A record with these details already exists',
              details: { key: 'uq_institute_mis' },
            },
          });
        }
        return mockResponse(201, { instituteId: 11 });
      }
      throw new Error(`Unexpected request ${init?.method ?? 'GET'} ${url}`);
    });

    const wrapper = mount(InstituteFormView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await fillRequired(wrapper);
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const alert = wrapper.find('[data-testid="form-error"]');
    expect(alert.text()).toContain('An institute with this MIS code already exists');
    expect(alert.text()).toContain('key: uq_institute_mis');
    expect(router.currentRoute.value.path).toBe('/institutes/new');

    // Retrying after correcting the MIS code succeeds.
    await wrapper.find('#inst-mis-code').setValue('GR10000098');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/institutes');
  });
});
