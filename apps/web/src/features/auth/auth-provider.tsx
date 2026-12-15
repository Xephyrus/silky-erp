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
  enrichSessionClaims,
  fetchMe,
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
    let cancelled = false;

    async function boot() {
      const stored = loadSessionFromStorage();
      if (!stored) {
        if (!cancelled) {
          setSession(null);
          setReady(true);
        }
        return;
      }

      const enriched = enrichSessionClaims(stored);
      setAuthSession(enriched);
      if (!cancelled) setSession(enriched);

      try {
        const me = await fetchMe();
        if (cancelled) return;
        const next: AuthSession = {
          ...enriched,
          email: me.email,
          displayName: me.displayName,
          tenantId: me.tenantId,
          roles: me.roles ?? [],
          permissions: me.permissions ?? [],
        };
        setAuthSession(next);
        setSession(next);
      } catch {
        // Keep JWT-derived claims; API will still enforce on each call.
      } finally {
        if (!cancelled) setReady(true);
      }
    }

    void boot();
    return () => {
      cancelled = true;
    };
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
    await apiLogin(email, password, tenantSlug);
    setSession(getAuthSession());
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
