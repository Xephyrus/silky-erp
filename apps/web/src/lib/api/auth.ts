import type { AuthUserDto, LoginResponse } from '@silky/contracts';
import {
  apiGet,
  clearAuthSession,
  loadSessionFromStorage,
  memorySession,
  rawRequest,
  refreshAccessToken,
  request,
  sessionFromAuthResponse,
  setAuthSession,
  waitForApiReady,
  type AuthSession,
} from './client';

export {
  AUTH_SESSION_EVENT,
  AUTH_STORAGE_KEY,
  type AuthSession,
  clearAuthSession,
  enrichSessionClaims,
  getAuthSession,
  loadSessionFromStorage,
  setAuthSession,
} from './client';

export async function login(
  email: string,
  password: string,
  tenantSlug = 'demo',
): Promise<LoginResponse> {
  await waitForApiReady();

  const data = await request<LoginResponse>(
    '/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({ email, password, tenantSlug }),
    },
    false,
  );

  setAuthSession(sessionFromAuthResponse(data));
  return data;
}

export async function refreshSession(): Promise<AuthSession | null> {
  return refreshAccessToken();
}

export async function logout(): Promise<void> {
  const current = memorySession ?? loadSessionFromStorage();
  if (current?.refreshToken) {
    try {
      await rawRequest(
        '/auth/logout',
        {
          method: 'POST',
          body: JSON.stringify({ refreshToken: current.refreshToken }),
        },
        false,
      );
    } catch {
      // ignore logout network errors
    }
  }
  clearAuthSession();
}

export async function fetchMe(): Promise<AuthUserDto> {
  return apiGet<AuthUserDto>('/auth/me');
}
