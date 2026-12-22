import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import StaffView from '../src/views/StaffView.vue';
import { clearToken } from '../src/auth/token';
import { chooseSelect, createTestContext, membership, mockResponse, selectOptions, stubFetch } from './helpers';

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

describe('StaffView', () => {
  it('scopes a principal to their own institute and shows the invitation link', async () => {
    const { pinia, router } = await createTestContext('/staff', (auth) => {
      auth.user = { id: 9, name: 'Principal One', userType: 'STAFF' };
      auth.memberships = [
        membership({
          membershipId: 4,
          organization: { id: 1, name: 'Shiksha Society', status: 'ACTIVE' },
          institute: { id: 10, name: 'Govt ITI Patna' },
          role: { code: 'PRINCIPAL', name: 'Principal' },
        }),
      ];
      auth.activeOrgId = 1;
      auth.institutes = [instituteSummary(10, 'Govt ITI Patna'), instituteSummary(21, 'Govt ITI Gaya')];
      auth.activeInstituteId = 10;
      auth.initialized = true;
    });

    const fetchMock = stubFetch((url, init) => {
      if (url === '/api/orgs/1/members?institute_id=10') {
        return mockResponse(200, {
          members: [
            {
              id: 4,
              status: 'ACTIVE',
              created_at: '2026-01-01T00:00:00Z',
              user_id: 9,
              name: 'Principal One',
              email: 'principal@example.in',
              mobile: null,
              role_code: 'PRINCIPAL',
              role_name: 'Principal',
              institute_id: 10,
              institute_name: 'Govt ITI Patna',
            },
          ],
        });
      }
      if (url === '/api/orgs/1/invitations' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body).toEqual({
          email: 'clerk@example.in',
          mobile: null,
          role_code: 'CLERK',
          institute_id: 10,
        });
        return mockResponse(201, { invitationId: 5, token: 'invite-token-123' });
      }
      throw new Error(`Unexpected request ${init?.method ?? 'GET'} ${url}`);
    });

    const wrapper = mount(StaffView, { global: { plugins: [pinia, router] } });
    await flushPromises();

    // The principal has no org-wide members.view, so only their institute is queried.
    expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/orgs/1/members?institute_id=10')).toBe(true);
    expect(wrapper.text()).toContain('Principal One');
    // Self-revoke is hidden.
    expect(wrapper.findAll('button').some((b) => b.text() === 'Revoke')).toBe(false);

    await wrapper.findAll('button').find((b) => b.text() === 'Invite staff')!.trigger('click');
    const roleOptions = selectOptions(wrapper, '#invite-role').map((o) => o.label);
    expect(roleOptions.some((text) => text.includes('ORG_ADMIN'))).toBe(false);
    expect(roleOptions.some((text) => text.includes('CLERK'))).toBe(true);

    await wrapper.find('#invite-email').setValue('clerk@example.in');
    await chooseSelect(wrapper, '#invite-role', 'CLERK');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const link = wrapper.find('[data-testid="invite-link"]');
    expect(link.exists()).toBe(true);
    expect(link.attributes('href')).toContain('/accept-invitation?token=invite-token-123');
  });
});
