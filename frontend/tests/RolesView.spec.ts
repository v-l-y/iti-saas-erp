import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import RolesView from '../src/views/RolesView.vue';
import MemberPermissionsView from '../src/views/MemberPermissionsView.vue';
import { chooseSelect, createTestContext, membership, mockResponse, stubFetch } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const catalogue = [
  { code: 'fees.collect', module: 'fees', description: 'Collect fees' },
  { code: 'fees.view', module: 'fees', description: 'View fees' },
  { code: 'org.manage', module: 'org', description: 'Edit organization' },
];

describe('RolesView', () => {
  it('creates a custom role and disables permissions the user does not hold', async () => {
    const { pinia, router } = await createTestContext('/roles', (auth) => {
      auth.user = { id: 1, name: 'HR', userType: 'STAFF' };
      auth.memberships = [
        membership({ membershipId: 1, role: { code: 'HR', name: 'HR' }, permissions: ['members.view', 'members.manage', 'fees.view', 'fees.collect'] }),
      ];
      auth.activeOrgId = 1;
    });
    let created: unknown = null;
    stubFetch((url, init) => {
      if (url === '/api/orgs/1/roles' && (!init?.method || init.method === 'GET')) {
        return mockResponse(200, { roles: [{ id: 3, code: 'CLERK', name: 'Office clerk', scope: 'INSTITUTE', custom: false, permissions: ['fees.view'] }], permissions: catalogue });
      }
      if (url === '/api/orgs/1/roles' && init?.method === 'POST') {
        created = JSON.parse(String(init.body));
        return mockResponse(201, { roleId: 50 });
      }
      throw new Error(`Unexpected ${url}`);
    });

    const wrapper = mount(RolesView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await wrapper.find('[data-testid="new-role"]').trigger('click');
    expect((wrapper.find('[data-testid="perm-org.manage"] input').element as HTMLInputElement).disabled).toBe(true);
    await wrapper.find('#role-code').setValue('cashier');
    await wrapper.find('#role-name').setValue('Cashier');
    await wrapper.find('[data-testid="perm-fees.collect"] input').setValue(true);
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(created).toEqual({ code: 'CASHIER', name: 'Cashier', scope: 'INSTITUTE', permissions: ['fees.collect'] });
    expect(wrapper.text()).toContain('Role created.');
  });
});

describe('MemberPermissionsView', () => {
  it('saves only the changed permissions as overrides', async () => {
    const { pinia, router } = await createTestContext('/staff/7/permissions', (auth) => {
      auth.user = { id: 1, name: 'Admin', userType: 'STAFF' };
      auth.memberships = [membership({ membershipId: 1, role: { code: 'ORG_ADMIN', name: 'Organization administrator' } })];
      auth.activeOrgId = 1;
    });
    let saved: unknown = null;
    stubFetch((url, init) => {
      if (url === '/api/orgs/1/members') {
        return mockResponse(200, { members: [{ id: 7, status: 'ACTIVE', created_at: '2026-12-01', user_id: 20, name: 'Ravi', email: 'r@x.in', mobile: null, role_code: 'CLERK', role_name: 'Office clerk', institute_id: 5, institute_name: 'Govt ITI Patna' }] });
      }
      if (url === '/api/orgs/1/roles') {
        return mockResponse(200, { roles: [{ id: 3, code: 'CLERK', name: 'Office clerk', scope: 'INSTITUTE', custom: false, permissions: ['fees.view'] }], permissions: catalogue });
      }
      if (url === '/api/orgs/1/members/7/permissions' && (!init?.method || init.method === 'GET')) return mockResponse(200, { overrides: [] });
      if (url === '/api/orgs/1/members/7/permissions' && init?.method === 'PUT') {
        saved = JSON.parse(String(init.body));
        return mockResponse(200, { ok: true });
      }
      throw new Error(`Unexpected ${url}`);
    });

    const wrapper = mount(MemberPermissionsView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    await chooseSelect(wrapper, '[data-testid="choice-fees.collect"]', 'GRANT');
    await chooseSelect(wrapper, '[data-testid="choice-fees.view"]', 'DENY');
    await wrapper.find('[data-testid="save-overrides"]').trigger('click');
    await flushPromises();
    expect(saved).toEqual({ overrides: [{ permission_code: 'fees.collect', effect: 'GRANT' }, { permission_code: 'fees.view', effect: 'DENY' }] });
  });
});
