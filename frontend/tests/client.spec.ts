import { afterEach, describe, expect, it, vi } from 'vitest';
import { request, setStepUpHandler, setUnauthorizedHandler } from '../src/api/client';
import { ApiError } from '../src/api/errors';
import { clearToken, getToken, setToken } from '../src/auth/token';
import { mockResponse } from './helpers';

afterEach(() => {
  clearToken();
  sessionStorage.clear();
  localStorage.clear();
  setUnauthorizedHandler(null);
  setStepUpHandler(null);
  vi.unstubAllGlobals();
});

describe('token storage', () => {
  it('keeps the token in memory and sessionStorage, never localStorage', () => {
    setToken('token-123');
    expect(getToken()).toBe('token-123');
    expect(sessionStorage.getItem('iti-saas-erp.token')).toBe('token-123');
    expect(localStorage.length).toBe(0);

    clearToken();
    expect(getToken()).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });
});

describe('API client', () => {
  it('sends the bearer token and returns parsed JSON', async () => {
    setToken('token-abc');
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(request('/auth/me')).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/auth/me');
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer token-abc' });
  });

  it('returns undefined for 204 responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(204)));
    await expect(request('/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('clears the session and calls the unauthorized handler on a 401 for an authenticated call', async () => {
    setToken('token-abc');
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Sign in required' } }),
      ),
    );

    await expect(request('/auth/me')).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expect(getToken()).toBeNull();
    expect(sessionStorage.length).toBe(0);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('does not clear a session or redirect when a public login call returns 401', async () => {
    setToken('existing-token');
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        mockResponse(401, { error: { code: 'INVALID_LOGIN', message: 'Wrong login or password' } }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      request('/auth/login', { method: 'POST', body: { login: 'x', password: 'y' }, auth: false }),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_LOGIN' });
    expect(getToken()).toBe('existing-token');
    expect(handler).not.toHaveBeenCalled();
    const [, init] = fetchMock.mock.calls[0]!;
    expect((init as RequestInit).headers).not.toHaveProperty('Authorization');
  });

  it('wraps network failures in a NETWORK_ERROR ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const error = await request('/auth/login', { method: 'POST', auth: false }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('asks for the password once for calls refused together, then sends them again', async () => {
    setToken('token-abc');
    let confirmed = false;
    const ask = vi.fn(async () => { confirmed = true; return true; });
    setStepUpHandler(ask);
    vi.stubGlobal('fetch', vi.fn(async () => (confirmed ? mockResponse(200, { ok: true }) : mockResponse(403, { error: { code: 'STEP_UP_REQUIRED', message: 'x' } }))));
    await expect(Promise.all([request('/a', { method: 'POST' }), request('/b', { method: 'POST' })])).resolves.toEqual([{ ok: true }, { ok: true }]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('gives the refusal back when the person cancels', async () => {
    setToken('token-abc');
    setStepUpHandler(async () => false);
    vi.stubGlobal('fetch', vi.fn(async () => mockResponse(403, { error: { code: 'STEP_UP_REQUIRED', message: 'x' } })));
    await expect(request('/a')).rejects.toMatchObject({ code: 'STEP_UP_REQUIRED' });
    expect(getToken()).toBe('token-abc');
  });
});
