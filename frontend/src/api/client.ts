import { clearToken, getToken } from '../auth/token';
import { ApiError } from './errors';

type UnauthorizedHandler = () => void;

let onUnauthorized: UnauthorizedHandler | null = null;

/** Registered once at startup so a 401 on any call clears the session and sends the user to login. */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorized = handler;
}

let onStepUp: (() => Promise<boolean>) | null = null;
let steppingUp: Promise<boolean> | null = null;

/** Asks for the password again. Resolves true when it was right, so the refused call can be sent once more. */
export function setStepUpHandler(handler: (() => Promise<boolean>) | null): void {
  onStepUp = handler;
}

/** One question also when several calls were refused together. */
function askAgain(): Promise<boolean> {
  steppingUp ??= (onStepUp?.() ?? Promise.resolve(false)).finally(() => { steppingUp = null; });
  return steppingUp;
}

export const API_BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api').replace(/\/$/, '');

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Set false for public endpoints (login, invitation acceptance). */
  auth?: boolean;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  try {
    return await send<T>(path, options);
  } catch (error) {
    // Refused before anything was done, so sending the same call again is safe.
    if (error instanceof ApiError && error.code === 'STEP_UP_REQUIRED' && (await askAgain())) return send<T>(path, options);
    throw error;
  }
}

async function send<T>(path: string, options: RequestOptions): Promise<T> {
  const { method = 'GET', body, auth = true } = options;
  const token = auth ? getToken() : null;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server');
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const apiError =
      payload && typeof payload === 'object' && 'error' in payload
        ? (payload as { error?: { code?: string; message?: string; details?: unknown } }).error
        : undefined;
    const error = new ApiError(
      response.status,
      apiError?.code || `HTTP_${response.status}`,
      apiError?.message || response.statusText || 'Request failed',
      apiError?.details,
    );
    if (response.status === 401 && auth && token) {
      clearToken();
      onUnauthorized?.();
    }
    throw error;
  }

  return payload as T;
}
