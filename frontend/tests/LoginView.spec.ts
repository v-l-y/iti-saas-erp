import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import LoginView from '../src/views/LoginView.vue';
import { clearToken } from '../src/auth/token';
import { createTestContext, mockResponse, stubFetch } from './helpers';

afterEach(() => {
  clearToken();
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const meBody = {
  user: { id: 7, name: 'Org Admin', userType: 'STAFF' },
  memberships: [
    {
      membershipId: 3,
      organization: { id: 2, name: 'Shiksha Society', status: 'ACTIVE' },
      institute: null,
      role: { code: 'ORG_ADMIN', name: 'Organization administrator' },
      permissions: ['org.view', 'institute.view', 'institute.manage', 'members.view', 'members.manage'],
    },
  ],
};

describe('LoginView', () => {
  it('signs in and navigates to the institutes page', async () => {
    const { pinia, router } = await createTestContext('/login');
    stubFetch((url) => {
      if (url === '/api/auth/login') {
        return mockResponse(200, {
          token: 'session-token',
          expiresInHours: 12,
          user: { id: 7, name: 'Org Admin', userType: 'STAFF' },
        });
      }
      if (url === '/api/auth/me') return mockResponse(200, meBody);
      if (url === '/api/orgs/2/institutes') return mockResponse(200, { institutes: [] });
      throw new Error(`Unexpected URL ${url}`);
    });

    const wrapper = mount(LoginView, { global: { plugins: [pinia, router] } });
    await wrapper.find('#login-id').setValue('admin@example.in');
    await wrapper.find('#login-password').setValue('Strong-pass-2026');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(router.currentRoute.value.path).toBe('/institutes');
    expect(sessionStorage.getItem('iti-saas-erp.token')).toBe('session-token');
  });

  it('shows the API error message and code for a failed sign-in', async () => {
    const { pinia, router } = await createTestContext('/login');
    stubFetch((url) => {
      if (url === '/api/auth/login') {
        return mockResponse(401, {
          error: { code: 'INVALID_LOGIN', message: 'Wrong login or password' },
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    });

    const wrapper = mount(LoginView, { global: { plugins: [pinia, router] } });
    await wrapper.find('#login-id').setValue('admin@example.in');
    await wrapper.find('#login-password').setValue('wrong-password');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const alert = wrapper.find('[data-testid="form-error"]');
    expect(alert.exists()).toBe(true);
    expect(alert.text()).toContain('Wrong login or password');
    expect(alert.text()).toContain('INVALID_LOGIN (HTTP 401)');
    expect(router.currentRoute.value.path).toBe('/login');
  });

  it('asks for both fields before calling the API', async () => {
    const { pinia, router } = await createTestContext('/login');
    const fetchMock = stubFetch(() => {
      throw new Error('fetch should not be called');
    });
    const wrapper = mount(LoginView, { global: { plugins: [pinia, router] } });
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.find('[data-testid="form-error"]').text()).toContain('Enter your email or mobile number');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks for the code of the app when two-step sign-in is on', async () => {
    const { pinia, router } = await createTestContext('/login');
    const sent: unknown[] = [];
    stubFetch((url, init) => {
      if (url === '/api/auth/login') {
        const body = JSON.parse(String(init?.body)) as { code?: string };
        sent.push(body);
        return body.code ? mockResponse(200, { token: 'session-token' }) : mockResponse(401, { error: { code: 'MFA_REQUIRED', message: 'x' } });
      }
      if (url === '/api/auth/me') return mockResponse(200, meBody);
      return mockResponse(200, { institutes: [] });
    });
    const wrapper = mount(LoginView, { global: { plugins: [pinia, router] } });
    await wrapper.find('#login-id').setValue('admin@example.in');
    await wrapper.find('#login-password').setValue('Strong-pass-2026');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.find('[data-testid="form-error"]').exists()).toBe(false);
    await wrapper.find('#login-code').setValue('123456');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(sent.at(-1)).toEqual({ login: 'admin@example.in', password: 'Strong-pass-2026', code: '123456' });
    expect(router.currentRoute.value.path).toBe('/institutes');
  });
});
