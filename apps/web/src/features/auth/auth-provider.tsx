'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  AUTH_SESSION_EVENT,
  AUTH_STORAGE_KEY,
  clearAuthSession,
  getAuthSession,
  loadSessionFromStorage,
  login as apiLogin,
  logout as apiLogout,
  refreshSession as apiRefreshSession,
  setAuthSession,
  type AuthSession,
} from '../../lib/api';

type AuthContextValue = {
  session: AuthSession | null;
  ready: boolean;
  login: (email: string, password: string, tenantSlug?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<boolean>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const stored = loadSessionFromStorage();
    setSession(stored);
    setReady(true);
  }, []);

  useEffect(() => {
    const onCleared = () => setSession(null);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== AUTH_STORAGE_KEY) return;
      if (!event.newValue) {
        clearAuthSession();
        return;
      }
      const stored = loadSessionFromStorage();
      setAuthSession(stored);
      setSession(stored);
    };
    window.addEventListener(AUTH_SESSION_EVENT, onCleared);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(AUTH_SESSION_EVENT, onCleared);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const login = useCallback(async (email: string, password: string, tenantSlug = 'demo') => {
    const data = await apiLogin(email, password, tenantSlug);
    const next: AuthSession = {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      tenantId: data.user.tenantId,
      email: data.user.email,
      displayName: data.user.displayName,
    };
    setAuthSession(next);
    setSession(next);
  }, []);

  const logout = useCallback(async () => {
    await apiLogout();
    setSession(null);
  }, []);

  const refreshSession = useCallback(async () => {
    const next = await apiRefreshSession();
    setSession(next);
    return Boolean(next);
  }, []);

  const value = useMemo(
    () => ({
      session: session ?? getAuthSession(),
      ready,
      login,
      logout,
      refreshSession,
    }),
    [session, ready, login, logout, refreshSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
