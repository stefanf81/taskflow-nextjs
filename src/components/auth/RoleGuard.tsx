'use client';

import { Fragment, useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  dashboardPathFor,
  isNoSessionError,
  SESSION_CHECK_FAILED_MESSAGE,
  useAuth,
  type UserRole,
} from '@/lib/auth/auth-context';
import { hasRenewableSession } from '@/lib/auth/session-hint';
import { useFlash } from '@/lib/ui/flash-context';
import { EmptyState } from '@/components/ui/EmptyState';

interface RoleGuardProps {
  requiredRole: Exclude<UserRole, ''>;
  children: ReactNode;
}

export function RoleGuard({ requiredRole, children }: RoleGuardProps) {
  const { role, sessionKey, isBootstrapDone, isSigningOut, bootstrap } = useAuth();
  const { setErrorMessage } = useFlash();
  const router = useRouter();

  useEffect(() => {
    if (isSigningOut) return;
    if (role === requiredRole) return;

    if (role === 'ROLE_ADMIN' || role === 'ROLE_CUSTOMER') {
      router.replace(dashboardPathFor(role));
      return;
    }

    let cancelled = false;
    if (!isBootstrapDone || hasRenewableSession()) {
      bootstrap()
        .then((resolved) => {
          if (cancelled || resolved === requiredRole) return;
          if (resolved === 'ROLE_ADMIN' || resolved === 'ROLE_CUSTOMER') {
            router.replace(dashboardPathFor(resolved));
          } else {
            router.replace('/');
          }
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          if (!isNoSessionError(err)) {
            setErrorMessage(SESSION_CHECK_FAILED_MESSAGE);
          }
          router.replace('/');
        });
    } else {
      router.replace('/');
    }

    return () => {
      cancelled = true;
    };
  }, [role, requiredRole, isBootstrapDone, isSigningOut, bootstrap, router, setErrorMessage]);

  if (isSigningOut) {
    return (
      <div className="w-full px-4 sm:px-8 lg:px-16 pt-16 max-w-2xl mx-auto">
        <EmptyState kind="loading" title="Signing out…" />
      </div>
    );
  }

  if (role !== requiredRole) {
    return (
      <div className="w-full px-4 sm:px-8 lg:px-16 pt-16 max-w-2xl mx-auto">
        <EmptyState kind="loading" title="Restoring your session…" />
      </div>
    );
  }

  return <Fragment key={sessionKey}>{children}</Fragment>;
}
