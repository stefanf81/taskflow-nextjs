'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { addDays, parseLocalDate } from '@taskflow/domain';
import type { CalendarAppointmentResponse } from '@/types/api';
import { appointmentsApi } from '@/lib/api/endpoints';
import { extractApiError } from '@/lib/api/validation';
import { useShopClock } from '@/lib/shop/shop-context';
import { formatLocalDate, formatTime12Hour } from '@/lib/time-utils';
import { useFlash } from '@/lib/ui/flash-context';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { chevronLeftIcon } from '@/components/ui/icons/chevron-left';
import { chevronRightIcon } from '@/components/ui/icons/chevron-right';
import { StatusBadge, toneForAppointmentStatus } from '@/components/ui/StatusBadge';
import { useAdminEvents } from '../admin-events-context';

const DAY_HEADER = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

export function AdminCalendarTab() {
  const { now } = useShopClock();
  const { setErrorMessage, setSuccessMessage } = useFlash();
  const { appointmentsVersion } = useAdminEvents();

  const [weekOffset, setWeekOffset] = useState(0);
  const [barberFilter, setBarberFilter] = useState('ALL');
  const [entries, setEntries] = useState<CalendarAppointmentResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const days = useMemo(() => {
    const startOffset = weekOffset * 7;
    return Array.from({ length: 7 }, (_, i) => addDays(now, startOffset + i));
  }, [now, weekOffset]);

  const fromDate = days[0] ?? '';
  const toDate = days[days.length - 1] ?? '';

  const [reloadTick, setReloadTick] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setReloadTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!fromDate || !toDate) return;
    const controller = new AbortController();
    appointmentsApi
      .listCalendar(fromDate, toDate, controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        setEntries(list);
        setLoadError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(extractApiError(err, 'Could not load calendar schedule.'));
        setLoading(false);
      });
    return () => controller.abort();
  }, [fromDate, toDate, appointmentsVersion, reloadTick]);

  const barbers = useMemo(
    () => Array.from(new Set(entries.map((e) => e.barberName))).sort(),
    [entries],
  );

  const filtered = useMemo(() => {
    if (barberFilter === 'ALL') return entries;
    return entries.filter((e) => e.barberName === barberFilter);
  }, [entries, barberFilter]);

  async function handleStatus(item: CalendarAppointmentResponse, status: 'APPROVED' | 'DENIED') {
    setErrorMessage(null);
    setBusyId(item.id);
    try {
      await appointmentsApi.updateStatus(item.id, status);
      setSuccessMessage(`${item.customerName}'s appointment ${status.toLowerCase()}.`);
      await load();
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not update appointment.'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black uppercase tracking-tight text-white">
            Schedule Calendar
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            {formatLocalDate(fromDate)} – {formatLocalDate(toDate)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by barber"
            value={barberFilter}
            onChange={(e) => setBarberFilter(e.target.value)}
            className="form-control text-xs py-1.5"
          >
            <option value="ALL">All barbers</option>
            {barbers.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <Button
            variant="secondary"
            size="sm"
            aria-label="Previous 7 days"
            onClick={() => setWeekOffset((w) => w - 1)}
          >
            <Icon icon={chevronLeftIcon} className="size-4" />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setWeekOffset(0)}>
            Today
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-label="Next 7 days"
            onClick={() => setWeekOffset((w) => w + 1)}
          >
            <Icon icon={chevronRightIcon} className="size-4" />
          </Button>
        </div>
      </div>

      {loadError ? (
        <EmptyState kind="error" title={loadError}>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </EmptyState>
      ) : loading && entries.length === 0 ? (
        <EmptyState kind="loading" title="Loading calendar…" />
      ) : (
        <div className="space-y-4">
          {days.map((dateStr) => {
            const dayItems = filtered
              .filter((e) => e.bookingDate === dateStr)
              .sort((a, b) => a.bookingTime.localeCompare(b.bookingTime));
            return (
              <section
                key={dateStr}
                className="p-4 rounded-xl bg-page border border-white/10 space-y-3"
              >
                <div className="flex items-center justify-between border-b border-white/5 pb-2">
                  <h3 className="text-sm font-black uppercase text-accent">
                    {DAY_HEADER.format(parseLocalDate(dateStr))}
                  </h3>
                  <span className="text-xs text-zinc-500">
                    {dayItems.length} {dayItems.length === 1 ? 'booking' : 'bookings'}
                  </span>
                </div>

                {dayItems.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-1">No bookings scheduled.</p>
                ) : (
                  <div className="space-y-2">
                    {dayItems.map((item) => (
                      <div
                        key={item.id}
                        className="p-3 rounded-lg bg-surface border border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-mono font-bold text-accent">
                              {formatTime12Hour(item.bookingTime)} –{' '}
                              {formatTime12Hour(item.bookingEndTime)}
                            </span>
                            <span className="text-sm font-bold text-white">
                              {item.customerName}
                            </span>
                            <StatusBadge tone={toneForAppointmentStatus(item.status)}>
                              {item.status}
                            </StatusBadge>
                          </div>
                          <p className="text-xs text-zinc-400">
                            {item.serviceType} · {item.barberName}
                          </p>
                        </div>

                        {item.status === 'PENDING' ? (
                          <div className="flex items-center gap-2 shrink-0">
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={busyId === item.id}
                              onClick={() => void handleStatus(item, 'APPROVED')}
                            >
                              Approve
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={busyId === item.id}
                              onClick={() => void handleStatus(item, 'DENIED')}
                            >
                              Deny
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
