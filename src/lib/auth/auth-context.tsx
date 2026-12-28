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
import { SessionChangedError, sessionCoordinator } from '@/lib/api/http-client';
import { ApiError } from '@/lib/api/validation';
import { hasRenewableSession } from './session-hint';

export type UserRole = 'ROLE_ADMIN' | 'ROLE_CUSTOMER' | '';

export const SESSION_CHANNEL_NAME = 'taskflow-session';
export const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please sign in again.';
export const SESSION_CHECK_FAILED_MESSAGE =
  'Could not reach the server to restore your session. Please try again in a moment.';

type SessionBroadcastMessage =
  | { type: 'signed-in'; tabId: string; username: string; role: UserRole }
  | { type: 'signed-out'; tabId: string };

export function isNoSessionError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

export function dashboardPathFor(role: UserRole): string {
  if (role === 'ROLE_ADMIN') return '/admin';
  if (role === 'ROLE_CUSTOMER') return '/customer';
  return '/';
}

function normalizeRole(raw: string | undefined): UserRole {
  return raw === 'ROLE_ADMIN' || raw === 'ROLE_CUSTOMER' ? raw : '';
}

function createTabId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function postSessionBroadcast(message: SessionBroadcastMessage): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(SESSION_CHANNEL_NAME);
    ch.postMessage(message);
    ch.close();
  } catch {
    // Best-effort cross-tab notification.
  }
}

interface AuthContextValue {
  username: string;
  role: UserRole;
  sessionKey: string;
  emailVerified: boolean;
  isLoggedIn: boolean;
  isBootstrapDone: boolean;
  isSigningOut: boolean;
  sessionExpiredNotice: string | null;
  loginPromptRequested: boolean;
  consumeLoginPrompt: () => void;
  clearSessionExpiredNotice: () => void;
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
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<UserRole>('');
  const [sessionVersion, setSessionVersion] = useState(0);
  const [emailVerified, setEmailVerified] = useState(true);
  const [isBootstrapDone, setIsBootstrapDone] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const [loginPromptRequested, setLoginPromptRequested] = useState(false);

  const [tabId] = useState(createTabId);
  const tabIdRef = useRef(tabId);
  const roleRef = useRef<UserRole>('');
  const usernameRef = useRef('');
  const isSigningOutRef = useRef(false);
  const bootstrapVersionRef = useRef(0);
  const inflightBootstrapRef = useRef<{ version: number; promise: Promise<UserRole> } | null>(null);

  const syncPrincipal = useCallback(
    (nextUsername: string, nextRole: UserRole, verified: boolean) => {
      roleRef.current = nextRole;
      usernameRef.current = nextUsername;
      setUsername(nextUsername);
      setRole(nextRole);
      setEmailVerified(verified);
    },
    [],
  );

  const clearSession = useCallback(() => {
    const wasLoggedIn = roleRef.current !== '';
    bootstrapVersionRef.current += 1;
    inflightBootstrapRef.current = null;
    sessionCoordinator.bumpEpoch();
    syncPrincipal('', '', true);
    setSessionVersion((v) => v + 1);
    setIsBootstrapDone(true);
    if (wasLoggedIn) {
      sessionCoordinator.notifySessionChanged('ended');
    }
  }, [syncPrincipal]);

  const applySession = useCallback(
    (res: LoginResponse) => {
      const nextRole = normalizeRole(res.role);
      const nextUsername = res.username ?? '';
      bootstrapVersionRef.current += 1;
      inflightBootstrapRef.current = null;
      sessionCoordinator.bumpEpoch();
      syncPrincipal(nextUsername, nextRole, res.emailVerified !== false);
      setSessionVersion((v) => v + 1);
      setSessionExpiredNotice(null);
      setLoginPromptRequested(false);
      setIsBootstrapDone(true);
      sessionCoordinator.notifySessionChanged(nextRole ? 'started' : 'ended');
      if (nextRole) {
        postSessionBroadcast({
          type: 'signed-in',
          tabId: tabIdRef.current,
          username: nextUsername,
          role: nextRole,
        });
      }
    },
    [syncPrincipal],
  );

  const bootstrap = useCallback(async (): Promise<UserRole> => {
    if (isSigningOutRef.current) {
      return roleRef.current;
    }
    const currentVersion = bootstrapVersionRef.current;
    if (inflightBootstrapRef.current && inflightBootstrapRef.current.version === currentVersion) {
      return inflightBootstrapRef.current.promise;
    }

    const promise = (async (): Promise<UserRole> => {
      try {
        let res: LoginResponse;
        try {
          res = await authApi.me();
        } catch (err) {
          if (bootstrapVersionRef.current !== currentVersion || isSigningOutRef.current) {
            return roleRef.current;
          }
          if (isNoSessionError(err) && hasRenewableSession()) {
            res = await sessionCoordinator.renewSession();
          } else {
            throw err;
          }
        }

        if (bootstrapVersionRef.current !== currentVersion || isSigningOutRef.current) {
          return roleRef.current;
        }

        const nextRole = normalizeRole(res.role);
        const nextUsername = res.username ?? '';
        const principalChanged =
          roleRef.current !== '' &&
          (roleRef.current !== nextRole || usernameRef.current !== nextUsername);

        if (principalChanged) {
          sessionCoordinator.bumpEpoch();
          sessionCoordinator.notifySessionChanged('ended');
          setSessionVersion((v) => v + 1);
        }

        syncPrincipal(nextUsername, nextRole, res.emailVerified !== false);
        setIsBootstrapDone(true);

        if (nextRole) {
          if (principalChanged) {
            sessionCoordinator.notifySessionChanged('started');
          }
          void sessionCoordinator.ensureCsrfToken().catch(() => undefined);
        }
        return nextRole;
      } catch (err) {
        if (
          err instanceof SessionChangedError ||
          bootstrapVersionRef.current !== currentVersion ||
          isSigningOutRef.current
        ) {
          return roleRef.current;
        }
        if (isNoSessionError(err)) {
          const wasLoggedIn = roleRef.current !== '';
          syncPrincipal('', '', true);
          setIsBootstrapDone(true);
          if (wasLoggedIn) {
            sessionCoordinator.bumpEpoch();
            sessionCoordinator.notifySessionChanged('ended');
          }
          return '';
        }
        throw err;
      } finally {
        if (inflightBootstrapRef.current?.version === currentVersion) {
          inflightBootstrapRef.current = null;
        }
      }
    })();

    inflightBootstrapRef.current = { version: currentVersion, promise };
    return promise;
  }, [syncPrincipal]);

  const login = useCallback(
    async (user: string, password: string): Promise<LoginResponse> => {
      const res = await authApi.login(user, password);
      applySession(res);
      // Initialize the XSRF-TOKEN cookie before returning so the very first post-login
      // mutation (such as email verification) does not fail with 403.
      await sessionCoordinator.ensureCsrfToken().catch(() => undefined);
      return res;
    },
    [applySession],
  );

  const register = useCallback(async (request: RegisterRequest): Promise<RegisterResponse> => {
    return authApi.register(request);
  }, []);

  /**
   * Signs out on the server BEFORE clearing local session state. If the server cannot confirm
   * sign-out (network/5xx), the session stays active and the error is rethrown so the caller does
   * not navigate away on a shared device while HttpOnly cookies remain valid.
   */
  const logout = useCallback(async (): Promise<void> => {
    if (isSigningOutRef.current) return;
    isSigningOutRef.current = true;
    setIsSigningOut(true);
    bootstrapVersionRef.current += 1;
    inflightBootstrapRef.current = null;
    sessionCoordinator.bumpEpoch();

    try {
      try {
        await authApi.logout();
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          await authApi.fetchCsrfToken();
          await authApi.logout();
        } else if (err instanceof ApiError && err.status === 401) {
          // Session is already invalid on the server; proceed with local cleanup.
        } else {
          throw err;
        }
      }

      syncPrincipal('', '', true);
      setSessionVersion((v) => v + 1);
      setIsBootstrapDone(true);
      setSessionExpiredNotice(null);
      setLoginPromptRequested(false);
      sessionCoordinator.notifySessionChanged('ended');
      postSessionBroadcast({ type: 'signed-out', tabId: tabIdRef.current });
    } finally {
      isSigningOutRef.current = false;
      setIsSigningOut(false);
    }
  }, [syncPrincipal]);

  const markEmailVerified = useCallback(() => {
    setEmailVerified(true);
  }, []);

  const consumeLoginPrompt = useCallback(() => {
    setLoginPromptRequested(false);
  }, []);

  const clearSessionExpiredNotice = useCallback(() => {
    setSessionExpiredNotice(null);
  }, []);

  // Subscribe to mid-session 401 expirations and background session renewals.
  useEffect(() => {
    const offUnauthorized = sessionCoordinator.onUnauthorized(() => {
      if (isSigningOutRef.current) return;
      const wasLoggedIn = roleRef.current !== '';
      clearSession();
      if (wasLoggedIn) {
        setSessionExpiredNotice(SESSION_EXPIRED_MESSAGE);
        setLoginPromptRequested(true);
      }
    });

    const offRenewed = sessionCoordinator.onSessionRenewed((res) => {
      if (isSigningOutRef.current) return;
      const nextRole = normalizeRole(res.role);
      const nextUsername = res.username ?? '';
      const principalChanged =
        roleRef.current !== '' &&
        (roleRef.current !== nextRole || usernameRef.current !== nextUsername);
      if (principalChanged) {
        // Advance the epoch BEFORE updating principal/notifying so any in-flight request from the
        // previous account is immediately aborted and never replayed under the new principal.
        sessionCoordinator.bumpEpoch();
        setSessionVersion((v) => v + 1);
      }
      syncPrincipal(nextUsername, nextRole, res.emailVerified !== false);
      setIsBootstrapDone(true);
      if (principalChanged) {
        sessionCoordinator.notifySessionChanged('ended');
        if (nextRole) sessionCoordinator.notifySessionChanged('started');
      }
    });

    return () => {
      offUnauthorized();
      offRenewed();
    };
  }, [clearSession, syncPrincipal]);

  // Cross-tab session sync (only open while signed in so guest landing stays bfcache-eligible)
  // plus pageshow bfcache restoration check.
  const isLoggedIn = role === 'ROLE_ADMIN' || role === 'ROLE_CUSTOMER';

  useEffect(() => {
    if (!isLoggedIn) return;

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(SESSION_CHANNEL_NAME);
        channel.onmessage = (event: MessageEvent<SessionBroadcastMessage>) => {
          const msg = event.data;
          if (!msg || msg.tabId === tabIdRef.current) return;
          if (msg.type === 'signed-out') {
            clearSession();
          } else if (
            msg.type === 'signed-in' &&
            (msg.username !== usernameRef.current || msg.role !== roleRef.current)
          ) {
            clearSession();
            void bootstrap().catch(() => undefined);
          }
        };
      } catch {
        channel = null;
      }
    }

    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && roleRef.current !== '') {
        void bootstrap().catch(() => undefined);
      }
    };
    window.addEventListener('pageshow', onPageShow);

    return () => {
      channel?.close();
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [isLoggedIn, clearSession, bootstrap]);

  // Boot-time session restore (only when the browser holds a renewable session hint).
  useEffect(() => {
    if (!hasRenewableSession()) {
      void Promise.resolve().then(() => setIsBootstrapDone(true));
      return;
    }
    void bootstrap().catch(() => undefined);
  }, [bootstrap]);

  const sessionKey = `${role}:${username}:${sessionVersion}`;

  const value = useMemo<AuthContextValue>(
    () => ({
      username,
      role,
      sessionKey,
      emailVerified,
      isLoggedIn,
      isBootstrapDone,
      isSigningOut,
      sessionExpiredNotice,
      loginPromptRequested,
      consumeLoginPrompt,
      clearSessionExpiredNotice,
      bootstrap,
      applySession,
      login,
      register,
      logout,
      markEmailVerified,
      clearSession,
    }),
    [
      username,
      role,
      sessionKey,
      emailVerified,
      isLoggedIn,
      isBootstrapDone,
      isSigningOut,
      sessionExpiredNotice,
      loginPromptRequested,
      consumeLoginPrompt,
      clearSessionExpiredNotice,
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
