'use client';

import { useCallback, useEffect, useState } from 'react';
import { isOverdue } from '@taskflow/domain';
import type { AppointmentItem, AppointmentStats } from '@/types/api';
import { appointmentsApi } from '@/lib/api/endpoints';
import { extractApiError } from '@/lib/api/validation';
import { formatUsd } from '@/lib/format';
import { useShopClock } from '@/lib/shop/shop-context';
import { formatLocalDate, formatTime12Hour } from '@/lib/time-utils';
import { useFlash } from '@/lib/ui/flash-context';
import { Button } from '@/components/ui/Button';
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

type StatusFilter = 'all' | 'pending' | 'approved' | 'denied';
const PAGE_SIZE = 10;

export function AdminAppointmentsTab() {
  const { now } = useShopClock();
  const { setErrorMessage, setSuccessMessage } = useFlash();
  const { appointmentsVersion } = useAdminEvents();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);

  const [items, setItems] = useState<AppointmentItem[]>([]);
  const [stats, setStats] = useState<AppointmentStats | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const [reloadTick, setReloadTick] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setReloadTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    appointmentsApi
      .listDashboard(statusFilter, debouncedSearch, page, PAGE_SIZE, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setItems(res.page.content);
        setTotalPages(res.page.page.totalPages);
        setStats(res.stats);
        setLoadError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(extractApiError(err, 'Could not load appointments.'));
        setLoading(false);
      });
    return () => controller.abort();
  }, [statusFilter, debouncedSearch, page, appointmentsVersion, reloadTick]);

  async function handleStatus(item: AppointmentItem, status: 'APPROVED' | 'DENIED') {
    setErrorMessage(null);
    setBusyId(item.id);
    try {
      await appointmentsApi.updateStatus(item.id, status);
      setSuccessMessage(`Appointment ${item.publicId} marked ${status.toLowerCase()}.`);
      await load();
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not update appointment status.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: AppointmentItem) {
    setErrorMessage(null);
    setBusyId(item.id);
    try {
      await appointmentsApi.deleteAppointment(item.id);
      setSuccessMessage(`Appointment ${item.publicId} deleted.`);
      await load();
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not delete appointment.'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black uppercase tracking-tight text-white">Appointments</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Review, approve, and track real-time customer bookings.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
          <Icon icon={refreshCwIcon} className="size-3.5" />
          Refresh
        </Button>
      </div>

      {/* KPI Stats */}
      {stats ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-page border border-white/10">
            <p className="text-xs text-zinc-400 uppercase font-bold">Total</p>
            <p className="text-2xl font-black text-white mt-1">{stats.total}</p>
          </div>
          <div className="p-4 rounded-xl bg-page border border-white/10">
            <p className="text-xs text-zinc-400 uppercase font-bold">Pending</p>
            <p className="text-2xl font-black text-amber-400 mt-1">{stats.pending}</p>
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
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Filter appointments by status"
          value={statusFilter}
          onChange={(next) => {
            setStatusFilter(next);
            setPage(0);
          }}
          options={[
            { value: 'all', label: 'All', badge: stats?.total },
            { value: 'pending', label: 'Pending', badge: stats?.pending },
            { value: 'approved', label: 'Approved', badge: stats?.approved },
            { value: 'denied', label: 'Denied', badge: stats?.denied },
          ]}
        />

        <div className="relative sm:w-64">
          <Icon
            icon={searchIcon}
            className="size-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="search"
            aria-label="Search appointments"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search customer, ref, barber…"
            className="search-input"
          />
        </div>
      </div>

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
            const overdue = item.status.toUpperCase() === 'PENDING' && isOverdue(item, now);
            const isBusy = busyId === item.id;

            return (
              <article
                key={item.id}
                className="p-4 rounded-xl bg-page border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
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

                <div className="flex items-center gap-2 shrink-0">
                  {item.status.toUpperCase() !== 'APPROVED' ? (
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
                  {item.status.toUpperCase() !== 'DENIED' ? (
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleStatus(item, 'DENIED')}
                    >
                      <Icon icon={xIcon} className="size-3.5" />
                      Deny
                    </Button>
                  ) : null}
                  <button
                    type="button"
                    className="action-btn btn-delete"
                    aria-label={`Delete appointment ${item.publicId}`}
                    disabled={isBusy}
                    onClick={() => void handleDelete(item)}
                  >
                    <Icon icon={trashIcon} className="size-4" />
                  </button>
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
    </div>
  );
}
