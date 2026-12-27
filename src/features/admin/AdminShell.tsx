'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { extractApiError } from '@/lib/api/validation';
import { useAuth } from '@/lib/auth/auth-context';
import { useFlash } from '@/lib/ui/flash-context';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { bellIcon } from '@/components/ui/icons/bell';
import { calendarDaysIcon } from '@/components/ui/icons/calendar-days';
import { circleCheckIcon } from '@/components/ui/icons/circle-check';
import { clipboardListIcon } from '@/components/ui/icons/clipboard-list';
import { scissorsIcon } from '@/components/ui/icons/scissors';
import { usersIcon } from '@/components/ui/icons/users';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAdminEvents } from './admin-events-context';

const ADMIN_SECTIONS = [
  { href: '/admin/appointments', label: 'Appointments', icon: clipboardListIcon },
  { href: '/admin/calendar', label: 'Calendar', icon: calendarDaysIcon },
  { href: '/admin/services', label: 'Service Catalog', icon: scissorsIcon },
  { href: '/admin/schedules', label: 'Schedules & Time-Off', icon: usersIcon },
  { href: '/admin/notifications', label: 'Notifications', icon: bellIcon },
] as const;

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout, isSigningOut } = useAuth();
  const { errorMessage, successMessage, setErrorMessage, setSuccessMessage } = useFlash();
  const { liveUpdatesEvicted, resumeLiveUpdates } = useAdminEvents();

  async function handleLogout() {
    setErrorMessage(null);
    try {
      await logout();
      router.replace('/');
    } catch (err) {
      setErrorMessage(
        extractApiError(err, 'Could not sign out right now. Your session may still be active.'),
      );
    }
  }

  return (
    <div className="w-full px-4 sm:px-8 lg:px-16 pt-12 pb-20">
      <PageHeader
        icon={circleCheckIcon}
        title="TaskFlow Owner Panel"
        subtitle="Secure Appointment Approval and Financial Analytics System"
      >
        <Button
          variant="danger"
          className="btn-logout"
          disabled={isSigningOut}
          onClick={() => void handleLogout()}
          title="Log out of owner panel"
        >
          {isSigningOut ? 'Signing out…' : 'Log Out'}
        </Button>
      </PageHeader>

      {errorMessage ? (
        <Alert tone="error" className="mb-6" dismissible onDismiss={() => setErrorMessage(null)}>
          {errorMessage}
        </Alert>
      ) : null}

      <div role="status">
        {successMessage ? (
          <Alert
            tone="success"
            announce={false}
            className="mb-6"
            dismissible
            onDismiss={() => setSuccessMessage(null)}
          >
            {successMessage}
          </Alert>
        ) : null}
      </div>

      {liveUpdatesEvicted ? (
        <Alert
          tone="warning"
          className="mb-6 live-updates-paused"
          action={
            <Button variant="secondary" size="sm" onClick={resumeLiveUpdates}>
              Reconnect
            </Button>
          }
        >
          Live updates are paused: this dashboard is open in other tabs or devices. New bookings
          show here again once you reconnect.
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <nav aria-label="Owner sections" className="lg:col-span-3 lg:sticky lg:top-6">
          <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {ADMIN_SECTIONS.map((section) => {
              const current = pathname === section.href;
              return (
                <li key={section.href} className="shrink-0 lg:shrink">
                  <Link
                    href={section.href}
                    aria-current={current ? 'page' : undefined}
                    className={`admin-nav-link flex items-center gap-2.5 whitespace-nowrap rounded-xl border px-3.5 py-2.5 text-sm font-bold transition-colors ${
                      current
                        ? 'bg-accent/10 text-accent border-accent/30'
                        : 'text-zinc-400 hover:text-zinc-100 border-transparent'
                    }`}
                  >
                    <Icon icon={section.icon} className="size-4 shrink-0" />
                    {section.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <main className="lg:col-span-9 min-w-0">
          <div className="card p-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
