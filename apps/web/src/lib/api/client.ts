import { t as translate } from '@silky/i18n';
import { getClientLocale } from '../../features/i18n/locale-store';
import { permissionsFromAccessToken } from '../permissions';
import type {
  LoginResponse,
  PageMeta,
  RefreshResponse,
} from '@silky/contracts';

/**
 * Resolve the API base for browser clients.
 *
 * - HTTPS pages must not call an HTTP backend directly (mixed content). For
 *   non-local hosted frontends (Netlify), use the same-origin `/api/v1` route
 *   that Netlify proxies to the Aliyun nginx port 80.
 * - Local dev keeps calling the local API on :3333.
 * - An explicit absolute HTTPS API base is still respected.
 */
function resolveApiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured) {
    if (
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:' &&
      configured.startsWith('http://')
    ) {
      return '/api/v1';
    }
    return configured.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]') {
      return '/api/v1';
    }
  }
  return 'http://localhost:3333/api/v1';
}

const API_BASE = resolveApiBase();
export const AUTH_STORAGE_KEY = 'silky.auth';
export const AUTH_SESSION_EVENT = 'silky:auth-session-changed';
const API_READY_MAX_ATTEMPTS = 3;
const API_READY_RETRY_MS = 750;
const API_READY_REQUEST_TIMEOUT_MS = 2_500;
/** Short-lived GET cache: kills StrictMode/parallel-panel duplicate reads. */
const GET_CACHE_TTL_MS = 2_000;

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  tenantId: string;
  email: string;
  displayName?: string;
  /** Role codes from login / refresh /me (UI hints). */
  roles?: string[];
  /** Permission codes (`resource:action`) — drives sidebar + route gate. */
  permissions?: string[];
};

export let memorySession: AuthSession | null = null;
let refreshInFlight: Promise<AuthSession | null> | null = null;

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type CachedGet = { value: unknown; expiresAt: number };

const getCache = new Map<string, CachedGet>();
const getInFlight = new Map<string, Promise<unknown>>();
let getCacheVersion = 0;

function invalidateGetCache(): void {
  getCacheVersion += 1;
  getCache.clear();
  getInFlight.clear();
}

function cacheScope(): string {
  const session = memorySession;
  return session ? `${session.tenantId}:${session.email}` : 'anonymous';
}

function notifyAuthSessionCleared(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_SESSION_EVENT));
  }
}

async function cachedGet<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const entry = getCache.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    return entry.value as T;
  }
  if (entry) {
    getCache.delete(key);
  }
  const existing = getInFlight.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const version = getCacheVersion;
  const promise = loader()
    .then((value) => {
      if (version === getCacheVersion) {
        getCache.set(key, {
          value,
          expiresAt: Date.now() + GET_CACHE_TTL_MS,
        });
      }
      return value;
    })
    .finally(() => {
      if (getInFlight.get(key) === promise) {
        getInFlight.delete(key);
      }
    });
  getInFlight.set(key, promise);
  return promise;
}

export function setAuthSession(session: AuthSession | null): void {
  const previous = memorySession;
  memorySession = session;
  if (
    !session ||
    !previous ||
    previous.tenantId !== session.tenantId ||
    previous.email !== session.email
  ) {
    invalidateGetCache();
  }
  if (typeof window === 'undefined') {
    return;
  }
  if (session) {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  } else {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  }
}

export function getAuthSession(): AuthSession | null {
  return memorySession;
}

/** Fill roles/permissions from the access-token payload when storage is stale. */
export function enrichSessionClaims(session: AuthSession): AuthSession {
  if (session.permissions && session.permissions.length > 0) {
    return session;
  }
  const claims = permissionsFromAccessToken(session.accessToken);
  if (!claims) return session;
  return {
    ...session,
    permissions: claims.permissions,
    roles: session.roles?.length ? session.roles : claims.roles,
  };
}

export function loadSessionFromStorage(): AuthSession | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
  if (!raw) {
    memorySession = null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.accessToken || !parsed?.refreshToken) {
      memorySession = null;
      return null;
    }
    const enriched = enrichSessionClaims(parsed);
    memorySession = enriched;
    return enriched;
  } catch {
    memorySession = null;
    return null;
  }
}

export function clearAuthSession(): void {
  setAuthSession(null);
  invalidateGetCache();
  notifyAuthSessionCleared();
}

function acceptLanguageHeaders(init?: HeadersInit): Headers {
  const headers = new Headers(init);
  headers.set('Accept-Language', getClientLocale());
  return headers;
}

export async function waitForApiReady(): Promise<void> {
  for (let attempt = 0; attempt < API_READY_MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const requestTimeout = setTimeout(
      () => controller.abort(),
      API_READY_REQUEST_TIMEOUT_MS,
    );

    try {
      const response = await fetch(`${API_BASE}/health/ready`, {
        cache: 'no-store',
        signal: controller.signal,
        headers: acceptLanguageHeaders(),
      });
      if (response.ok) {
        return;
      }
    } catch (error) {
      if (!(error instanceof TypeError) && !(error instanceof DOMException)) {
        throw error;
      }
    } finally {
      clearTimeout(requestTimeout);
    }

    if (attempt < API_READY_MAX_ATTEMPTS - 1) {
      await new Promise((resolve) => setTimeout(resolve, API_READY_RETRY_MS));
    }
  }

  throw new ApiError(
    503,
    translate(getClientLocale(), 'errors.apiNotReady'),
  );
}

export function sessionFromAuthResponse(data: LoginResponse | RefreshResponse): AuthSession {
  return {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    tenantId: data.user.tenantId,
    email: data.user.email,
    displayName: data.user.displayName,
    roles: data.user.roles ?? [],
    permissions: data.user.permissions ?? [],
  };
}

async function parseError(path: string, response: Response): Promise<ApiError> {
  const text = await response.text();
  let message = `API ${path} failed: ${response.status}`;
  try {
    const json = text ? (JSON.parse(text) as { message?: string | string[] }) : null;
    if (json?.message) {
      message = Array.isArray(json.message) ? json.message.join('; ') : json.message;
    } else if (text) {
      message = text;
    }
  } catch {
    if (text) {
      message = text;
    }
  }
  return new ApiError(response.status, message);
}

export async function rawRequest<T>(
  path: string,
  init: RequestInit = {},
  auth = true,
): Promise<T> {
  const headers = acceptLanguageHeaders(init.headers);
  headers.set('Content-Type', 'application/json');

  if (auth) {
    const token = memorySession?.accessToken;
    if (!token) {
      throw new ApiError(
        401,
        translate(getClientLocale(), 'errors.notLoggedIn'),
      );
    }
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });

  if (!response.ok) {
    throw await parseError(path, response);
  }

  const method = (init.method ?? 'GET').toUpperCase();
  if (method !== 'GET') {
    // Any successful write invalidates read caches so the follow-up refresh
    // in the panels never renders stale list data.
    invalidateGetCache();
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const body = (await response.json()) as { data: T };
  return body.data;
}

export async function refreshAccessToken(): Promise<AuthSession | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    const current = memorySession ?? loadSessionFromStorage();
    if (!current?.refreshToken) {
      clearAuthSession();
      return null;
    }

    const performRefresh = async (): Promise<AuthSession | null> => {
      // Another tab may have already rotated the token while we waited for
      // the cross-tab lock. Reuse its session instead of replaying a revoked
      // refresh token (which triggers server-side reuse detection).
      const latest = loadSessionFromStorage();
      if (latest && latest.refreshToken !== current.refreshToken) {
        setAuthSession(latest);
        return latest;
      }
      try {
        const data = await rawRequest<RefreshResponse>(
          '/auth/refresh',
          {
            method: 'POST',
            body: JSON.stringify({ refreshToken: current.refreshToken }),
          },
          false,
        );
        const active = memorySession;
        if (active?.refreshToken !== current.refreshToken) {
          return active;
        }
        const next = sessionFromAuthResponse(data);
        setAuthSession(next);
        return next;
      } catch {
        const active = memorySession;
        if (active?.refreshToken === current.refreshToken) {
          clearAuthSession();
          return null;
        }
        return active;
      }
    };

    const locks =
      typeof navigator !== 'undefined' ? navigator.locks : undefined;
    return locks
      ? locks.request('silky-auth-refresh', performRefresh)
      : performRefresh();
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

export async function request<T>(
  path: string,
  init: RequestInit = {},
  auth = true,
): Promise<T> {
  try {
    return await rawRequest<T>(path, init, auth);
  } catch (err) {
    const skipRefresh =
      !auth ||
      path === '/auth/login' ||
      path === '/auth/refresh' ||
      path === '/auth/logout';
    if (skipRefresh || !(err instanceof ApiError) || err.status !== 401) {
      throw err;
    }
    const refreshed = await refreshAccessToken();
    if (!refreshed) {
      throw err;
    }
    return rawRequest<T>(path, init, auth);
  }
}

export async function apiGet<T>(path: string): Promise<T> {
  return cachedGet(`get:${cacheScope()}:${path}`, () => request<T>(path));
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function apiDelete<T = { ok: true }>(path: string): Promise<T> {
  return request<T>(path, { method: 'DELETE' });
}

export type PagedResult<T> = {
  items: T[];
  meta: PageMeta;
};

async function requestPagedUncached<T>(path: string): Promise<PagedResult<T>> {
  const doFetch = async (): Promise<PagedResult<T>> => {
    const token = memorySession?.accessToken;
    if (!token) {
      throw new ApiError(
        401,
        translate(getClientLocale(), 'errors.notLoggedIn'),
      );
    }
    const headers = acceptLanguageHeaders();
    headers.set('Content-Type', 'application/json');
    headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    if (!response.ok) {
      throw await parseError(path, response);
    }
    const body = (await response.json()) as { data: T[]; meta: PageMeta };
    return {
      items: body.data ?? [],
      meta: body.meta,
    };
  };

  try {
    return await doFetch();
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) {
      throw err;
    }
    const refreshed = await refreshAccessToken();
    if (!refreshed) {
      throw err;
    }
    return doFetch();
  }
}

export async function requestPaged<T>(path: string): Promise<PagedResult<T>> {
  return cachedGet(`paged:${cacheScope()}:${path}`, () => requestPagedUncached<T>(path));
}
