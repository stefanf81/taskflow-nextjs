'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { isCustomerCancellable } from '@taskflow/domain';
import type { AppointmentItem } from '@/types/api';
import { appointmentsApi } from '@/lib/api/endpoints';
import { SessionChangedError } from '@/lib/api/http-client';
import { extractApiError } from '@/lib/api/validation';
import { useAuth } from '@/lib/auth/auth-context';
import { downloadTextFile, ICS_MIME_TYPE } from '@/lib/download';
import { useShopClock } from '@/lib/shop/shop-context';
import { formatLocalDate, formatTime12Hour } from '@/lib/time-utils';
import { useFlash } from '@/lib/ui/flash-context';
import { Alert } from '@/components/ui/Alert';
import { Button, ButtonLink } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { calendarIcon } from '@/components/ui/icons/calendar';
import { circleUserIcon } from '@/components/ui/icons/circle-user';
import { clockIcon } from '@/components/ui/icons/clock';
import { downloadIcon } from '@/components/ui/icons/download';
import { repeatIcon } from '@/components/ui/icons/repeat';
import { scissorsIcon } from '@/components/ui/icons/scissors';
import { userRoundIcon } from '@/components/ui/icons/user-round';
import { PageHeader } from '@/components/ui/PageHeader';
import { ReschedulePicker } from '@/components/ui/ReschedulePicker';
import { StatusBadge, toneForAppointmentStatus } from '@/components/ui/StatusBadge';
import { EmailVerification } from './EmailVerification';

const PAGE_SIZE = 10;

function isCalendarExportable(status: string): boolean {
  const upper = status.toUpperCase();
  return upper === 'PENDING' || upper === 'APPROVED';
}

export function CustomerPortal() {
  const { emailVerified, logout, isSigningOut } = useAuth();
  const { now } = useShopClock();
  const { errorMessage, successMessage, setErrorMessage, setSuccessMessage } = useFlash();
  const router = useRouter();

  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [confirmCancelItem, setConfirmCancelItem] = useState<AppointmentItem | null>(null);
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const setItemBusy = useCallback((id: string, busy: boolean) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const loadAppointments = useCallback(
    async (targetPage = page) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setLoadError(null);
      try {
        const res = await appointmentsApi.listCustomerAppointments(
          targetPage,
          PAGE_SIZE,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setAppointments(res.content);
        setTotalPages(res.page.totalPages);
        setLoading(false);
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        setLoadError(extractApiError(err, 'Could not load your appointments.'));
        setLoading(false);
      }
    },
    [page],
  );

  useEffect(() => {
    if (!emailVerified) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAppointments(page);
    });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [emailVerified, page, loadAppointments]);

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

  async function handleCancel(item: AppointmentItem) {
    setActionError(null);
    setItemBusy(item.publicId, true);
    try {
      await appointmentsApi.cancelCustomerAppointment(item.publicId);
      setConfirmCancelItem(null);
      setSuccessMessage(`Appointment ${item.publicId} has been cancelled.`);
      await loadAppointments(page);
    } catch (err) {
      if (err instanceof SessionChangedError) return;
      setActionError(extractApiError(err, 'Could not cancel this appointment.'));
    } finally {
      setItemBusy(item.publicId, false);
    }
  }

  async function handleReschedule(item: AppointmentItem, bookingDate: string, bookingTime: string) {
    setActionError(null);
    setItemBusy(item.publicId, true);
    try {
      const updated = await appointmentsApi.customerReschedule(item.publicId, {
        bookingDate,
        bookingTime,
      });
      setReschedulingId(null);
      setSuccessMessage(
        `Appointment ${updated.publicId} moved to ${formatLocalDate(updated.bookingDate)} at ${formatTime12Hour(updated.bookingTime)}. It is pending the shop's confirmation again.`,
      );
      await loadAppointments(page);
    } catch (err) {
      if (err instanceof SessionChangedError) return;
      setActionError(extractApiError(err, 'Could not reschedule this appointment.'));
    } finally {
      setItemBusy(item.publicId, false);
    }
  }

  async function handleDownloadIcs(item: AppointmentItem) {
    setActionError(null);
    try {
      const exported = await appointmentsApi.exportCustomerCalendar(item.publicId);
      const ok = downloadTextFile(exported.content, exported.filename, ICS_MIME_TYPE);
      if (!ok) {
        setActionError('Could not start calendar download in this browser.');
      }
    } catch (err) {
      if (err instanceof SessionChangedError) return;
      setActionError(extractApiError(err, 'Could not download the calendar file.'));
    }
  }

  return (
    <main className="block w-full px-4 sm:px-8 lg:px-16 pt-12 pb-20">
      <PageHeader
        icon={circleUserIcon}
        title="My Appointments"
        subtitle="View, reschedule, or manage your upcoming barbershop bookings"
      >
        {emailVerified ? (
          <ButtonLink href="/customer/book">Book Another Appointment</ButtonLink>
        ) : null}
        <Button
          variant="danger"
          className="btn-logout"
          disabled={isSigningOut}
          onClick={() => void handleLogout()}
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

      {actionError ? (
        <Alert tone="error" className="mb-6" dismissible onDismiss={() => setActionError(null)}>
          {actionError}
        </Alert>
      ) : null}

      {!emailVerified ? (
        <EmailVerification />
      ) : (
        <div className="card p-6">
          <h2 className="sr-only">Your appointments</h2>
          {loadError ? (
            <EmptyState kind="error" title={loadError}>
              <Button variant="secondary" onClick={() => void loadAppointments(page)}>
                Retry
              </Button>
            </EmptyState>
          ) : loading && appointments.length === 0 ? (
            <EmptyState kind="loading" title="Loading your appointments…" />
          ) : appointments.length === 0 ? (
            <EmptyState
              title="You have no appointments yet."
              description="Book your first visit to get started."
            >
              <ButtonLink href="/customer/book">Book an appointment</ButtonLink>
            </EmptyState>
          ) : (
            <div className="space-y-4">
              {appointments.map((item) => {
                const cancellable = isCustomerCancellable(item, now);
                const exportable = isCalendarExportable(item.status);
                const isBusy = busyIds.has(item.publicId);
                const isRescheduling = reschedulingId === item.publicId;

                return (
                  <article
                    key={item.id}
                    className="p-5 rounded-2xl bg-page border border-white/10 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h3 className="text-base font-extrabold text-white inline-flex items-center gap-2">
                            <Icon icon={scissorsIcon} className="size-4 text-accent" />
                            {item.serviceType}
                          </h3>
                          <StatusBadge tone={toneForAppointmentStatus(item.status)}>
                            {item.status}
                          </StatusBadge>
                          <span className="text-xs font-mono text-zinc-500">{item.publicId}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400">
                          <span className="inline-flex items-center gap-1">
                            <Icon icon={userRoundIcon} className="size-3.5 text-accent" />
                            {item.barberName}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Icon icon={calendarIcon} className="size-3.5 text-accent" />
                            {formatLocalDate(item.bookingDate)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Icon icon={clockIcon} className="size-3.5 text-accent" />
                            {formatTime12Hour(item.bookingTime)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {exportable ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleDownloadIcs(item)}
                          >
                            <Icon icon={downloadIcon} className="size-3.5" />
                            .ics
                          </Button>
                        ) : null}
                        {cancellable ? (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={isBusy}
                              onClick={() =>
                                setReschedulingId(isRescheduling ? null : item.publicId)
                              }
                            >
                              <Icon icon={repeatIcon} className="size-3.5" />
                              Reschedule
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => setConfirmCancelItem(item)}
                            >
                              {isBusy ? 'Cancelling…' : 'Cancel'}
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>

                    {isRescheduling ? (
                      <ReschedulePicker
                        publicId={item.publicId}
                        currentDate={item.bookingDate}
                        currentTime={item.bookingTime}
                        isSubmitting={isBusy}
                        onConfirm={(d, t) => void handleReschedule(item, d, t)}
                        onCancel={() => setReschedulingId(null)}
                      />
                    ) : null}
                  </article>
                );
              })}

              {totalPages > 1 ? (
                <div className="flex items-center justify-between pt-4 border-t border-white/10">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Previous
                  </Button>
                  <span className="text-xs text-zinc-400">
                    Page {page + 1} of {totalPages}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page + 1 >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}

      {confirmCancelItem ? (
        <ConfirmDialog
          title="Cancel Appointment"
          description={`Cancel your ${confirmCancelItem.serviceType} appointment (${confirmCancelItem.publicId}) on ${formatLocalDate(confirmCancelItem.bookingDate)} at ${formatTime12Hour(confirmCancelItem.bookingTime)}? This cannot be undone.`}
          confirmLabel="Cancel Appointment"
          busy={busyIds.has(confirmCancelItem.publicId)}
          onConfirm={() => void handleCancel(confirmCancelItem)}
          onCancel={() => setConfirmCancelItem(null)}
        />
      ) : null}
    </main>
  );
}
