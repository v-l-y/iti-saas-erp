import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import PlatformOrganizationsView from '../src/views/PlatformOrganizationsView.vue';
import PlatformOrganizationNewView from '../src/views/PlatformOrganizationNewView.vue';
import type { useAuthStore } from '../src/stores/auth';
import { chooseSelect, createTestContext, mockResponse, selectValue, stubFetch } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const plans = [
  { code: 'TRIAL', name: 'Trial', billing_cycle: 'MONTHLY', price: '0.00', currency: 'INR', max_institutes: 1, max_students: 50, max_users: 5, trial_days: 30 },
  { code: 'ONE', name: 'One ITI', billing_cycle: 'YEARLY', price: '12000.00', currency: 'INR', max_institutes: 1, max_students: 500, max_users: 20, trial_days: 0 },
];

function platformAdmin() {
  return (auth: ReturnType<typeof useAuthStore>): void => {
    auth.user = { id: 1, name: 'Platform', userType: 'PLATFORM' };
    auth.memberships = [];
  };
}

describe('PlatformOrganizationsView', () => {
  it('lists every customer with its plan', async () => {
    const { pinia, router } = await createTestContext('/platform/organizations', platformAdmin());
    stubFetch((url) => {
      if (url === '/api/platform/organizations') {
        return mockResponse(200, {
          organizations: [
            { id: 9, code: 'shiksha', display_name: 'Shiksha Society', status: 'TRIAL', created_at: '2026-12-01', plan_code: 'TRIAL', subscription_status: 'TRIALING', current_period_end: '2026-12-31' },
          ],
        });
      }
      throw new Error(`Unexpected ${url}`);
    });

    const wrapper = mount(PlatformOrganizationsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    const table = wrapper.find('[data-testid="platform-organizations"]');
    expect(table.text()).toContain('Shiksha Society');
    expect(table.text()).toContain('TRIAL');
    expect(table.text()).toContain('2026-12-31');
  });

  it('renews a trial customer on a paid plan', async () => {
    const { pinia, router } = await createTestContext('/platform/organizations', platformAdmin());
    const org = { id: 9, code: 'shiksha', display_name: 'Shiksha Society', status: 'TRIAL', created_at: '2026-12-01', plan_code: 'TRIAL', subscription_status: 'EXPIRED', current_period_end: '2026-12-20' };
    const sent: unknown[] = [];
    stubFetch((url, init) => {
      if (url === '/api/platform/organizations') return mockResponse(200, { organizations: [org] });
      if (url === '/api/platform/plans') return mockResponse(200, { plans });
      if (url === '/api/platform/organizations/9/subscription/renew') {
        sent.push(JSON.parse(String(init?.body)));
        return mockResponse(200, { ok: true, subscription: { plan_code: 'ONE', status: 'ACTIVE', current_period_start: '2026-12-23', current_period_end: '2027-12-22' } });
      }
      throw new Error(`Unexpected ${url}`);
    });
    const wrapper = mount(PlatformOrganizationsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'Renew')!.trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="renew-form"]').trigger('submit');
    await flushPromises();
    expect(sent).toEqual([]); // the trial plan is not chosen by itself
    await chooseSelect(wrapper, '[data-testid="renew-plan"]', 'ONE');
    await wrapper.find('[data-testid="renew-form"]').trigger('submit');
    await flushPromises();
    expect(sent).toEqual([{ plan_code: 'ONE', expected_period_end: '2026-12-20', payment_reference: null }]);
    expect(wrapper.find('[role="status"]').text()).toContain('2027-12-22');
  });

  it('hides the list from people who are not platform administrators', async () => {
    const { pinia, router } = await createTestContext('/platform/organizations', (auth) => {
      auth.user = { id: 2, name: 'Staff', userType: 'STAFF' };
    });
    stubFetch(() => {
      throw new Error('The page must not call the API for a staff user');
    });

    const wrapper = mount(PlatformOrganizationsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    expect(wrapper.find('[data-testid="platform-organizations"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('Only platform administrators can see this page.');
  });
});

describe('PlatformOrganizationNewView', () => {
  it('onboards an organization on the chosen plan and shows the invitation link', async () => {
    const { pinia, router } = await createTestContext('/platform/organizations/new', platformAdmin());
    let sent: unknown = null;
    stubFetch((url, init) => {
      if (url === '/api/platform/plans') return mockResponse(200, { plans });
      if (url === '/api/platform/organizations' && init?.method === 'POST') {
        sent = JSON.parse(String(init.body));
        return mockResponse(201, { organizationId: 42, invitation: { invitationId: 7, token: 'tok-abc' } });
      }
      throw new Error(`Unexpected ${url}`);
    });

    const wrapper = mount(PlatformOrganizationNewView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    expect(selectValue(wrapper, '[data-testid="org-plan"]')).toBe('TRIAL');

    await wrapper.find('#org-code').setValue('shiksha-society');
    await wrapper.find('#org-legal-name').setValue('Shiksha Seva Society');
    await wrapper.find('#org-display-name').setValue('Shiksha Society');
    await chooseSelect(wrapper, '[data-testid="org-plan"]', 'ONE');
    await wrapper.find('#org-admin-email').setValue('admin@shiksha.in');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(sent).toEqual({
      code: 'shiksha-society',
      legal_name: 'Shiksha Seva Society',
      display_name: 'Shiksha Society',
      org_type: 'SOCIETY',
      plan_code: 'ONE',
      registration_no: null,
      contact_email: 'admin@shiksha.in',
      admin: { email: 'admin@shiksha.in', mobile: null },
    });
    expect(wrapper.find('[data-testid="onboard-result"]').text()).toContain('42');
    expect(wrapper.find('[data-testid="onboard-invite-link"]').attributes('href')).toContain('tok-abc');
  });

  it('needs an administrator email or mobile', async () => {
    const { pinia, router } = await createTestContext('/platform/organizations/new', platformAdmin());
    stubFetch((url) => {
      if (url === '/api/platform/plans') return mockResponse(200, { plans });
      throw new Error(`Unexpected ${url}`);
    });

    const wrapper = mount(PlatformOrganizationNewView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('#org-code').setValue('shiksha-society');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.find('[data-testid="form-error"]').text()).toContain('email or mobile');
    expect(wrapper.find('[data-testid="onboard-result"]').exists()).toBe(false);
  });
});
