import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import AcceptInvitationView from '../src/views/AcceptInvitationView.vue';
import { clearToken } from '../src/auth/token';
import { createTestContext, mockResponse, stubFetch } from './helpers';

afterEach(() => {
  clearToken();
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('AcceptInvitationView', () => {
  it('accepts an invitation token and asks the user to sign in', async () => {
    const { pinia, router } = await createTestContext('/accept-invitation?token=invite-token-123');
    const fetchMock = stubFetch((url, init) => {
      if (url === '/api/auth/invitations/accept' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body).toEqual({
          token: 'invite-token-123',
          name: 'New Principal',
          password: 'Strong-pass-2026',
        });
        return mockResponse(200, { userId: 12, organizationId: 1 });
      }
      throw new Error(`Unexpected request ${url}`);
    });

    const wrapper = mount(AcceptInvitationView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    // The token is removed from the address bar but kept in memory for the submit.
    expect(router.currentRoute.value.query.token).toBeUndefined();
    await wrapper.find('#invite-name').setValue('New Principal');
    await wrapper.find('#invite-password').setValue('Strong-pass-2026');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(wrapper.find('[data-testid="invitation-accepted"]').text()).toContain('Invitation accepted');
  });

  it('explains when the link is missing a token', async () => {
    const { pinia, router } = await createTestContext('/accept-invitation');
    const wrapper = mount(AcceptInvitationView, { global: { plugins: [pinia, router] } });
    expect(wrapper.text()).toContain('This page needs an invitation link');
    expect(wrapper.find('form').exists()).toBe(false);
  });
});
