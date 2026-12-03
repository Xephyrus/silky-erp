const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api/v1';

export type AuthSession = {
  accessToken: string;
  tenantId: string;
  email: string;
};

let memorySession: AuthSession | null = null;

export function setAuthSession(session: AuthSession | null): void {
  memorySession = session;
}

export function getAuthSession(): AuthSession | null {
  return memorySession;
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  auth = true,
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');

  if (auth) {
    const token = memorySession?.accessToken;
    if (!token) {
      throw new Error('Not authenticated. Call login first.');
    }
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`API ${path} failed: ${response.status} ${text}`);
  }

  const body = (await response.json()) as { data: T };
  return body.data;
}

export async function apiGet<T>(path: string): Promise<T> {
  return request<T>(path);
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function login(email: string, password: string, tenantSlug = 'demo') {
  const data = await request<{
    accessToken: string;
    user: { tenantId: string; email: string };
  }>(
    '/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({ email, password, tenantSlug }),
    },
    false,
  );

  setAuthSession({
    accessToken: data.accessToken,
    tenantId: data.user.tenantId,
    email: data.user.email,
  });

  return data;
}
