'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isOverdue, isSlotInPast } from '@taskflow/domain';
import type { AppointmentItem, AppointmentStats } from '@/types/api';
import { appointmentsApi } from '@/lib/api/endpoints';
import { SessionChangedError, sessionCoordinator } from '@/lib/api/http-client';
import { ApiError, extractApiError } from '@/lib/api/validation';
import { formatUsd } from '@/lib/format';
import { useShopClock } from '@/lib/shop/shop-context';
import { formatLocalDate, formatTime12Hour } from '@/lib/time-utils';
import { useFlash } from '@/lib/ui/flash-context';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { alarmClockIcon } from '@/components/ui/icons/alarm-clock';
import { checkIcon } from '@/components/ui/icons/check';
import { dollarSignIcon } from '@/components/ui/icons/dollar-sign';
import { refreshCwIcon } from '@/components/ui/icons/refresh-cw';
import { searchIcon } from '@/components/ui/icons/search';
import { trashIcon } from '@/components/ui/icons/trash';
import { xIcon } from '@/components/ui/icons/x';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { StatusBadge, toneForAppointmentStatus } from '@/components/ui/StatusBadge';
import { useAdminEvents } from '../admin-events-context';

type StatusFilter = 'all' | 'pending' | 'approved' | 'overdue' | 'denied' | 'cancelled';
const PAGE_SIZE = 10;

export function AdminAppointmentsTab() {
  const { now } = useShopClock();
  const { setErrorMessage, setSuccessMessage } = useFlash();
  const { appointmentsVersion, expectOwnChange } = useAdminEvents();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);

  const [items, setItems] = useState<AppointmentItem[]>([]);
  const [stats, setStats] = useState<AppointmentStats | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<ReadonlySet<number>>(new Set());
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<number>>(new Set());
  const [bulkApproving, setBulkApproving] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [confirmCancelItem, setConfirmCancelItem] = useState<AppointmentItem | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const bulkAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const querySeqRef = useRef(0);

  const setItemBusy = useCallback((id: number, busy: boolean) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const requestRefresh = useCallback(() => {
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const offSession = sessionCoordinator.onSessionChanged(() => {
      bulkAbortRef.current?.abort();
    });
    return () => {
      mountedRef.current = false;
      bulkAbortRef.current?.abort();
      offSession();
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++querySeqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await appointmentsApi.listDashboard(
        statusFilter,
        debouncedSearch,
        page,
        PAGE_SIZE,
        controller.signal,
      );
      if (controller.signal.aborted || querySeqRef.current !== seq) return;
      if (
        res.page.content.length === 0 &&
        res.page.page.totalPages > 0 &&
        page >= res.page.page.totalPages
      ) {
        setPage(res.page.page.totalPages - 1);
        return;
      }
      setItems(res.page.content);
      setStats(res.stats);
      setTotalPages(res.page.page.totalPages);
      setLoading(false);
    } catch (err: unknown) {
      if (controller.signal.aborted || querySeqRef.current !== seq) return;
      if (err instanceof SessionChangedError) return;
      setLoadError(extractApiError(err, 'Could not load appointments.'));
      setLoading(false);
    }
  }, [statusFilter, debouncedSearch, page]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [load, appointmentsVersion, refreshTick]);

  const approvableIds = useMemo(() => {
    const ids = new Set<number>();
    for (const item of items) {
      const upper = item.status.toUpperCase();
      if (
        (upper === 'PENDING' || upper === 'DENIED') &&
        !isSlotInPast(item.bookingDate, item.bookingTime, now)
      ) {
        ids.add(item.id);
      }
    }
    return ids;
  }, [items, now]);

  const pendingApprovableOnPage = useMemo(
    () =>
      items.filter((item) => item.status.toUpperCase() === 'PENDING' && approvableIds.has(item.id)),
    [items, approvableIds],
  );

  const selectedPending = useMemo(
    () => pendingApprovableOnPage.filter((item) => selectedIds.has(item.id)),
    [pendingApprovableOnPage, selectedIds],
  );

  const allPendingSelected =
    pendingApprovableOnPage.length > 0 && selectedPending.length === pendingApprovableOnPage.length;

  function toggleSelected(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function toggleAllPending() {
    setSelectedIds(
      allPendingSelected ? new Set() : new Set(pendingApprovableOnPage.map((item) => item.id)),
    );
  }

  async function handleStatus(item: AppointmentItem, status: 'APPROVED' | 'DENIED') {
    setErrorMessage(null);
    setItemBusy(item.id, true);
    const settleEcho = expectOwnChange(item.id);
    try {
      await appointmentsApi.updateStatus(item.id, status);
      settleEcho(true);
      if (!mountedRef.current) return;
      setSuccessMessage(`Appointment ${item.publicId} marked ${status.toLowerCase()}.`);
      requestRefresh();
    } catch (err) {
      settleEcho(false);
      if (!mountedRef.current || err instanceof SessionChangedError) return;
      setErrorMessage(extractApiError(err, 'Could not update appointment status.'));
    } finally {
      if (mountedRef.current) setItemBusy(item.id, false);
    }
  }

  async function handleCancelAppointment(item: AppointmentItem) {
    setErrorMessage(null);
    setItemBusy(item.id, true);
    const settleEcho = expectOwnChange(item.id);
    try {
      await appointmentsApi.deleteAppointment(item.id);
      settleEcho(true);
      if (!mountedRef.current) return;
      setConfirmCancelItem(null);
      setSuccessMessage(`Appointment ${item.publicId} cancelled.`);
      requestRefresh();
    } catch (err) {
      settleEcho(false);
      if (!mountedRef.current || err instanceof SessionChangedError) return;
      setErrorMessage(extractApiError(err, 'Could not cancel appointment.'));
    } finally {
      if (mountedRef.current) setItemBusy(item.id, false);
    }
  }

  async function handleBulkApprove() {
    const targets = selectedPending;
    if (targets.length === 0 || bulkApproving) return;
    setErrorMessage(null);
    setBulkApproving(true);

    bulkAbortRef.current?.abort();
    const controller = new AbortController();
    bulkAbortRef.current = controller;
    const startEpoch = sessionCoordinator.epoch;

    let approved = 0;
    let firstError: unknown = null;
    try {
      for (const item of targets) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          sessionCoordinator.epoch !== startEpoch
        ) {
          break;
        }
        const settleEcho = expectOwnChange(item.id);
        try {
          await appointmentsApi.updateStatus(item.id, 'APPROVED');
          settleEcho(true);
          approved += 1;
        } catch (err) {
          settleEcho(false);
          if (err instanceof SessionChangedError) break;
          if (firstError === null) firstError = err;
          if (err instanceof ApiError && err.status === 401) break;
        }
      }

      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        sessionCoordinator.epoch !== startEpoch
      ) {
        return;
      }

      setSelectedIds(new Set());
      const failedCount = targets.length - approved;
      if (failedCount === 0) {
        setSuccessMessage(
          `${approved} ${approved === 1 ? 'appointment' : 'appointments'} approved. Client notification emails queued.`,
        );
      } else if (!(firstError instanceof ApiError && firstError.status === 401)) {
        const reason = extractApiError(firstError, 'Please try again.');
        setErrorMessage(
          approved === 0
            ? `None of the ${targets.length} selected appointments could be approved. ${reason}`
            : `Approved ${approved} of ${targets.length}; ${failedCount} could not be approved. ${reason}`,
        );
      }
      requestRefresh();
    } finally {
      if (bulkAbortRef.current === controller) {
        bulkAbortRef.current = null;
      }
      if (mountedRef.current) {
        setBulkApproving(false);
      }
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black uppercase tracking-tight text-white">Appointments</h2>
          <p className="text-xs text-zinc-400">
            Review, approve, and track real-time customer bookings.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
          <Icon icon={refreshCwIcon} className="size-3.5" />
          Refresh
        </Button>
      </div>

      {/* KPI Strip */}
      {stats ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-page border border-white/10">
            <p className="text-xs text-zinc-400 uppercase font-bold">Pending</p>
            <p className="text-2xl font-black text-warning mt-1">{stats.pending}</p>
          </div>
          <div className="p-4 rounded-xl bg-page border border-white/10">
            <p className="text-xs text-zinc-400 uppercase font-bold">Approved</p>
            <p className="text-2xl font-black text-success mt-1">{stats.approved}</p>
          </div>
          <div className="p-4 rounded-xl bg-page border border-white/10">
            <p className="text-xs text-zinc-400 uppercase font-bold inline-flex items-center gap-1">
              <Icon icon={alarmClockIcon} className="size-3.5 text-danger" />
              Overdue
            </p>
            <p className="text-2xl font-black text-danger mt-1">{stats.overdue}</p>
          </div>
          <div className="p-4 rounded-xl bg-page border border-white/10">
            <p className="text-xs text-zinc-400 uppercase font-bold inline-flex items-center gap-1">
              <Icon icon={dollarSignIcon} className="size-3.5 text-accent" />
              Revenue
            </p>
            <p className="text-2xl font-black text-accent mt-1">
              {formatUsd(stats.approvedRevenue)}
            </p>
          </div>
        </div>
      ) : null}

      {/* Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Filter appointments by status"
          value={statusFilter}
          onChange={(next) => {
            setStatusFilter(next);
            setSelectedIds(new Set());
            setPage(0);
          }}
          options={[
            { value: 'all', label: 'All', badge: stats?.total },
            { value: 'pending', label: 'Pending', badge: stats?.pending },
            { value: 'approved', label: 'Approved', badge: stats?.approved },
            { value: 'overdue', label: 'Overdue', badge: stats?.overdue },
            { value: 'denied', label: 'Denied', badge: stats?.denied },
            { value: 'cancelled', label: 'Cancelled' },
          ]}
        />

        <div className="relative lg:w-64">
          <Icon
            icon={searchIcon}
            className="size-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="search"
            aria-label="Search appointments"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search customer, email, phone, or ref…"
            className="search-input"
          />
        </div>
      </div>

      {/* Bulk Approval Bar */}
      {pendingApprovableOnPage.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-page border border-white/10">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={allPendingSelected}
              onChange={toggleAllPending}
              aria-label="Select all approvable pending appointments on this page"
            />
            <span>Select all pending ({pendingApprovableOnPage.length})</span>
          </label>
          <Button
            variant="primary"
            size="sm"
            disabled={selectedPending.length === 0 || bulkApproving}
            onClick={() => void handleBulkApprove()}
          >
            <Icon icon={checkIcon} className="size-3.5" />
            {bulkApproving ? 'Approving…' : `Approve Selected (${selectedPending.length})`}
          </Button>
        </div>
      ) : null}

      {/* Appointments List */}
      {loadError ? (
        <EmptyState kind="error" title={loadError}>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </EmptyState>
      ) : loading && items.length === 0 ? (
        <EmptyState kind="loading" title="Loading appointments…" />
      ) : items.length === 0 ? (
        <EmptyState title="No matching appointments found." />
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const upperStatus = item.status.toUpperCase();
            const isCancelled = upperStatus === 'CANCELLED';
            const canApprove = approvableIds.has(item.id);
            const canDeny = upperStatus === 'PENDING' || upperStatus === 'APPROVED';
            const canCancel = upperStatus === 'PENDING' || upperStatus === 'APPROVED';
            const canBulkSelect = upperStatus === 'PENDING' && canApprove;
            const overdue = upperStatus === 'PENDING' && isOverdue(item, now);
            const isBusy = busyIds.has(item.id) || bulkApproving;

            return (
              <article
                key={item.id}
                className={`p-4 rounded-xl bg-page border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  overdue ? 'border-l-2 border-l-danger' : ''
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  {canBulkSelect ? (
                    <input
                      type="checkbox"
                      checked={selectedIds.has(item.id)}
                      onChange={() => toggleSelected(item.id)}
                      disabled={isBusy}
                      aria-label={`Select appointment ${item.publicId}`}
                      className="mt-1 cursor-pointer"
                    />
                  ) : null}
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-extrabold text-white">{item.customerName}</h3>
                      <span className="text-xs font-mono text-zinc-500">{item.publicId}</span>
                      <StatusBadge tone={toneForAppointmentStatus(item.status)}>
                        {item.status}
                      </StatusBadge>
                      {overdue ? <StatusBadge tone="alarm">Overdue</StatusBadge> : null}
                    </div>
                    <p className="text-xs text-zinc-300">
                      <strong>{item.serviceType}</strong> with{' '}
                      <span className="text-accent">{item.barberName}</span>
                    </p>
                    <p className="text-xs text-zinc-400">
                      {formatLocalDate(item.bookingDate)} at {formatTime12Hour(item.bookingTime)} ·{' '}
                      {item.customerEmail} · {item.customerPhone}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isCancelled && canApprove ? (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleStatus(item, 'APPROVED')}
                    >
                      <Icon icon={checkIcon} className="size-3.5" />
                      Approve
                    </Button>
                  ) : null}
                  {!isCancelled && canDeny ? (
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleStatus(item, 'DENIED')}
                    >
                      <Icon icon={xIcon} className="size-3.5" />
                      {upperStatus === 'APPROVED' ? 'Revoke' : 'Deny'}
                    </Button>
                  ) : null}
                  {canCancel ? (
                    <button
                      type="button"
                      className="action-btn btn-delete"
                      aria-label={`Cancel appointment ${item.publicId}`}
                      disabled={isBusy}
                      onClick={() => setConfirmCancelItem(item)}
                    >
                      <Icon icon={trashIcon} className="size-4" />
                    </button>
                  ) : null}
                </div>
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

      {confirmCancelItem ? (
        <ConfirmDialog
          title="Cancel Appointment"
          description={`Cancel appointment ${confirmCancelItem.publicId} for ${confirmCancelItem.customerName} (${confirmCancelItem.serviceType} on ${formatLocalDate(confirmCancelItem.bookingDate)} at ${formatTime12Hour(confirmCancelItem.bookingTime)})?`}
          confirmLabel="Cancel Appointment"
          busy={busyIds.has(confirmCancelItem.id)}
          onConfirm={() => void handleCancelAppointment(confirmCancelItem)}
          onCancel={() => setConfirmCancelItem(null)}
        />
      ) : null}
    </div>
  );
}
