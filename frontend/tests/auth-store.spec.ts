import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useAuthStore } from '../src/stores/auth';
import { clearToken, setToken } from '../src/auth/token';
import { mockResponse, stubFetch } from './helpers';

afterEach(() => {
  clearToken();
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('auth store', () => {
  it('logs in, loads memberships and institutes, keeps the token in sessionStorage only', async () => {
    setActivePinia(createPinia());
    const fetchMock = stubFetch((url) => {
      if (url === '/api/auth/login') {
        return mockResponse(200, {
          token: 'session-token',
          expiresInHours: 12,
          user: { id: 7, name: 'Org Admin', userType: 'STAFF' },
        });
      }
      if (url === '/api/auth/me') {
        return mockResponse(200, {
          user: { id: 7, name: 'Org Admin', userType: 'STAFF' },
          memberships: [
            {
              membershipId: 3,
              organization: { id: 2, name: 'Shiksha Society', status: 'ACTIVE' },
              institute: null,
              role: { code: 'ORG_ADMIN', name: 'Organization administrator' },
              permissions: ['org.view', 'institute.view', 'institute.manage'],
            },
          ],
        });
      }
      if (url === '/api/orgs/2/institutes') {
        return mockResponse(200, {
          institutes: [
            {
              id: 9,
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
          ],
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    });

    const auth = useAuthStore();
    await auth.login('admin@example.in', 'Strong-pass-2026');

    expect(auth.isAuthenticated).toBe(true);
    expect(auth.user).toEqual({ id: 7, name: 'Org Admin', userType: 'STAFF' });
    expect(auth.activeOrgId).toBe(2);
    expect(auth.institutes).toHaveLength(1);
    expect(auth.activeInstituteId).toBe(9);
    expect(auth.canOrg('institute.manage')).toBe(true);
    expect(sessionStorage.getItem('iti-saas-erp.token')).toBe('session-token');
    expect(localStorage.length).toBe(0);
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/auth/login');

    await auth.logout();
    expect(auth.isAuthenticated).toBe(false);
    expect(auth.user).toBeNull();
    expect(sessionStorage.getItem('iti-saas-erp.token')).toBeNull();
  });

  it('clears the session when restoring a stored token that returns 401', async () => {
    setActivePinia(createPinia());
    setToken('expired-token');
    stubFetch(() =>
      mockResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Sign in required' } }),
    );

    const auth = useAuthStore();
    await expect(auth.restore()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(auth.isAuthenticated).toBe(false);
    expect(sessionStorage.getItem('iti-saas-erp.token')).toBeNull();
  });
});
