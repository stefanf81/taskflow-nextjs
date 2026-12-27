'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { LoginResponse, RegisterRequest, RegisterResponse } from '@/types/api';
import { authApi } from '@/lib/api/endpoints';
import { sessionCoordinator } from '@/lib/api/http-client';
import { ApiError } from '@/lib/api/validation';
import { hasRenewableSession } from './session-hint';

export type UserRole = 'ROLE_ADMIN' | 'ROLE_CUSTOMER' | '';

export const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please sign in again.';
export const SESSION_CHECK_FAILED_MESSAGE =
  'Could not reach the server to restore your session. Please try again in a moment.';

export function isNoSessionError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

export function dashboardPathFor(role: UserRole): string {
  if (role === 'ROLE_ADMIN') return '/admin';
  if (role === 'ROLE_CUSTOMER') return '/customer';
  return '/';
}

interface AuthContextValue {
  role: UserRole;
  emailVerified: boolean;
  isLoggedIn: boolean;
  isBootstrapDone: boolean;
  bootstrap: () => Promise<UserRole>;
  applySession: (res: LoginResponse) => void;
  login: (username: string, password: string) => Promise<LoginResponse>;
  register: (request: RegisterRequest) => Promise<RegisterResponse>;
  logout: () => Promise<void>;
  markEmailVerified: () => void;
  clearSession: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<UserRole>('');
  const [emailVerified, setEmailVerified] = useState(true);
  const [isBootstrapDone, setIsBootstrapDone] = useState(false);
  const inflightBootstrapRef = useRef<Promise<UserRole> | null>(null);

  const clearSession = useCallback(() => {
    sessionCoordinator.bumpEpoch();
    setRole('');
    setEmailVerified(true);
  }, []);

  const applySession = useCallback((res: LoginResponse) => {
    sessionCoordinator.bumpEpoch();
    const nextRole: UserRole =
      res.role === 'ROLE_ADMIN' || res.role === 'ROLE_CUSTOMER' ? res.role : '';
    setRole(nextRole);
    setEmailVerified(res.emailVerified !== false);
    setIsBootstrapDone(true);
  }, []);

  const bootstrap = useCallback(async (): Promise<UserRole> => {
    if (inflightBootstrapRef.current) {
      return inflightBootstrapRef.current;
    }

    const promise = (async (): Promise<UserRole> => {
      try {
        let res: LoginResponse;
        try {
          res = await authApi.me();
        } catch (err) {
          if (isNoSessionError(err) && hasRenewableSession()) {
            res = await sessionCoordinator.renewSession();
          } else {
            throw err;
          }
        }
        const nextRole: UserRole =
          res.role === 'ROLE_ADMIN' || res.role === 'ROLE_CUSTOMER' ? res.role : '';
        setRole(nextRole);
        setEmailVerified(res.emailVerified !== false);
        setIsBootstrapDone(true);
        return nextRole;
      } catch (err) {
        if (isNoSessionError(err)) {
          setRole('');
          setEmailVerified(true);
          setIsBootstrapDone(true);
          return '';
        }
        throw err;
      } finally {
        inflightBootstrapRef.current = null;
      }
    })();

    inflightBootstrapRef.current = promise;
    return promise;
  }, []);

  const login = useCallback(
    async (username: string, password: string): Promise<LoginResponse> => {
      const res = await authApi.login(username, password);
      applySession(res);
      return res;
    },
    [applySession],
  );

  const register = useCallback(async (request: RegisterRequest): Promise<RegisterResponse> => {
    return authApi.register(request);
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    clearSession();
    try {
      await authApi.logout();
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        try {
          await authApi.fetchCsrfToken();
          await authApi.logout();
        } catch {
          // Best-effort cleanup: local session is already cleared.
        }
      }
    }
  }, [clearSession]);

  const markEmailVerified = useCallback(() => {
    setEmailVerified(true);
  }, []);

  // Subscribe to mid-session 401 expirations from protected API requests.
  useEffect(() => {
    return sessionCoordinator.onUnauthorized(() => {
      clearSession();
    });
  }, [clearSession]);

  // Boot-time CSRF prefetch & session restore (only when the browser holds a renewable session).
  useEffect(() => {
    if (!hasRenewableSession()) {
      void Promise.resolve().then(() => setIsBootstrapDone(true));
      return;
    }
    void authApi.fetchCsrfToken().catch(() => undefined);
    void bootstrap().catch(() => undefined);
  }, [bootstrap]);

  const value = useMemo<AuthContextValue>(
    () => ({
      role,
      emailVerified,
      isLoggedIn: role === 'ROLE_ADMIN' || role === 'ROLE_CUSTOMER',
      isBootstrapDone,
      bootstrap,
      applySession,
      login,
      register,
      logout,
      markEmailVerified,
      clearSession,
    }),
    [
      role,
      emailVerified,
      isBootstrapDone,
      bootstrap,
      applySession,
      login,
      register,
      logout,
      markEmailVerified,
      clearSession,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
