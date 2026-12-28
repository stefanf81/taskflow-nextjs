'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hoursOn, isSlotInPast, isoWeekday, parseLocalDate } from '@taskflow/domain';
import type { Barber, CalendarAppointmentResponse } from '@/types/api';
import { appointmentsApi, barbersApi } from '@/lib/api/endpoints';
import { extractApiError } from '@/lib/api/validation';
import { useShopClock } from '@/lib/shop/shop-context';
import { formatLocalDate, formatTime12Hour } from '@/lib/time-utils';
import { useFlash } from '@/lib/ui/flash-context';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { checkIcon } from '@/components/ui/icons/check';
import { chevronLeftIcon } from '@/components/ui/icons/chevron-left';
import { chevronRightIcon } from '@/components/ui/icons/chevron-right';
import { trashIcon } from '@/components/ui/icons/trash';
import { xIcon } from '@/components/ui/icons/x';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { StatusBadge, toneForAppointmentStatus } from '@/components/ui/StatusBadge';
import { useAdminEvents } from '../admin-events-context';
import {
  buildGrid,
  calendarHours,
  datesOf,
  hourLabel,
  rangeOf,
  shiftDate,
  stepOf,
  type CalendarView,
} from './calendar-grid';

const ALL_BARBERS = '';

const DAY_TITLE = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});
const SHORT_DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' });

interface CalendarColumn {
  key: string;
  label: string;
  detail: string;
  today: boolean;
  closed: boolean;
}

export function AdminCalendarTab() {
  const { now, today, rules } = useShopClock();
  const { setErrorMessage, setSuccessMessage } = useFlash();
  const { appointmentsVersion, expectOwnChange } = useAdminEvents();

  const [view, setView] = useState<CalendarView>('week');
  const [manualAnchor, setManualAnchor] = useState<string | null>(null);
  const anchor = manualAnchor ?? today;
  const [barberFilter, setBarberFilter] = useState<string>(ALL_BARBERS);
  const [confirmAction, setConfirmAction] = useState<{
    kind: 'revoke' | 'cancel';
    entry: CalendarAppointmentResponse;
  } | null>(null);

  const [roster, setRoster] = useState<Barber[]>([]);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [entries, setEntries] = useState<CalendarAppointmentResponse[]>([]);
  const [loadedRangeKey, setLoadedRangeKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const range = useMemo(() => rangeOf(view, anchor), [view, anchor]);
  const rangeKey = `${range.from}|${range.to}`;

  // Load barber roster for Day view columns and Week view barber filter.
  useEffect(() => {
    const controller = new AbortController();
    barbersApi
      .listAdmin(controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) {
          setRoster(list);
          setRosterError(null);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setRosterError(extractApiError(err, 'Could not load barber roster.'));
        }
      });
    return () => controller.abort();
  }, []);

  const loadCalendar = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      const list = await appointmentsApi.listCalendar(range.from, range.to, controller.signal);
      if (controller.signal.aborted) return;
      setEntries(list);
      setLoadedRangeKey(rangeKey);
      setLoading(false);
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      setLoadError(extractApiError(err, 'Could not load calendar bookings.'));
      setLoading(false);
    }
  }, [range.from, range.to, rangeKey]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadCalendar();
    });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [loadCalendar, appointmentsVersion]);

  // Guard against stale bookings from a previous range appearing under the new range's columns.
  const inRange = useMemo(() => {
    if (loadedRangeKey !== rangeKey) return [];
    return entries.filter((e) => e.bookingDate >= range.from && e.bookingDate <= range.to);
  }, [entries, loadedRangeKey, rangeKey, range.from, range.to]);

  const barberNames = useMemo(() => {
    const names = new Set(roster.map((b) => b.name));
    for (const appt of inRange) {
      names.add(appt.barberName);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [roster, inRange]);

  const activeBarber =
    barberFilter !== ALL_BARBERS && barberNames.includes(barberFilter) ? barberFilter : ALL_BARBERS;

  const shown = useMemo(() => {
    if (view !== 'week' || activeBarber === ALL_BARBERS) return inRange;
    return inRange.filter((appt) => appt.barberName === activeBarber);
  }, [view, activeBarber, inRange]);

  const selected = useMemo(
    () => shown.find((appt) => appt.id === selectedId) ?? null,
    [shown, selectedId],
  );

  const title = useMemo(() => {
    if (view === 'day') return DAY_TITLE.format(parseLocalDate(range.from));
    const end = parseLocalDate(range.to);
    return `${SHORT_DATE.format(parseLocalDate(range.from))} – ${SHORT_DATE.format(end)}, ${end.getFullYear()}`;
  }, [view, range.from, range.to]);

  const dates = useMemo(() => datesOf(range), [range]);

  const columns = useMemo<CalendarColumn[]>(() => {
    if (view === 'day') {
      return barberNames.map((name) => ({
        key: name,
        label: name,
        detail: '',
        today: false,
        closed: false,
      }));
    }
    return dates.map((date) => {
      const parsed = parseLocalDate(date);
      return {
        key: date,
        label: WEEKDAY.format(parsed),
        detail: String(parsed.getDate()),
        today: date === today,
        closed: hoursOn(rules, isoWeekday(parsed)) === undefined,
      };
    });
  }, [view, barberNames, dates, today, rules]);

  const rows = useMemo(() => {
    const hours = calendarHours(rules, dates, shown);
    return buildGrid(
      shown,
      columns.map((c) => c.key),
      (appt) => (view === 'day' ? appt.barberName : appt.bookingDate),
      hours,
    );
  }, [rules, dates, shown, columns, view]);

  function openDay(date: string) {
    setManualAnchor(date);
    setView('day');
    setSelectedId(null);
  }

  function closeDetail() {
    setSelectedId(null);
    if (openerRef.current && openerRef.current.isConnected) {
      openerRef.current.focus();
    }
  }

  async function handleStatus(entry: CalendarAppointmentResponse, status: 'APPROVED' | 'DENIED') {
    setErrorMessage(null);
    setBusyId(entry.id);
    const settleEcho = expectOwnChange(entry.id);
    try {
      await appointmentsApi.updateStatus(entry.id, status);
      settleEcho(true);
      setConfirmAction(null);
      setSuccessMessage(`Appointment for ${entry.customerName} marked ${status.toLowerCase()}.`);
      if (status === 'DENIED') setSelectedId(null);
      await loadCalendar();
    } catch (err) {
      settleEcho(false);
      setErrorMessage(extractApiError(err, 'Could not update appointment.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelAppointment(entry: CalendarAppointmentResponse) {
    setErrorMessage(null);
    setBusyId(entry.id);
    const settleEcho = expectOwnChange(entry.id);
    try {
      await appointmentsApi.deleteAppointment(entry.id);
      settleEcho(true);
      setConfirmAction(null);
      setSelectedId(null);
      setSuccessMessage(`Appointment for ${entry.customerName} cancelled.`);
      await loadCalendar();
    } catch (err) {
      settleEcho(false);
      setErrorMessage(extractApiError(err, 'Could not cancel appointment.'));
    } finally {
      setBusyId(null);
    }
  }

  const canApproveSelected =
    selected !== null &&
    selected.status.toUpperCase() === 'PENDING' &&
    !isSlotInPast(selected.bookingDate, selected.bookingTime, now);

  return (
    <div className="space-y-6">
      {/* Header & Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black uppercase tracking-tight text-white">{title}</h2>
          <p className="text-xs text-zinc-400">
            Active bookings holding a slot ({view === 'day' ? 'by barber' : 'by day'}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            aria-label={view === 'day' ? 'Previous day' : 'Previous week'}
            onClick={() => setManualAnchor((a) => shiftDate(a ?? today, -stepOf(view)))}
          >
            <Icon icon={chevronLeftIcon} className="size-4" />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setManualAnchor(null)}>
            Today
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-label={view === 'day' ? 'Next day' : 'Next week'}
            onClick={() => setManualAnchor((a) => shiftDate(a ?? today, stepOf(view)))}
          >
            <Icon icon={chevronRightIcon} className="size-4" />
          </Button>
        </div>
      </div>

      {/* View mode, Date Jump, Barber filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Calendar view"
          value={view}
          onChange={(next) => {
            setView(next);
            setSelectedId(null);
          }}
          options={[
            { value: 'day', label: 'Day' },
            { value: 'week', label: 'Week' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Jump to date"
            value={anchor}
            onChange={(e) => {
              if (e.target.value) setManualAnchor(e.target.value);
            }}
            className="form-control text-xs py-2"
          />

          {view === 'week' ? (
            <select
              aria-label="Filter calendar by barber"
              value={activeBarber}
              onChange={(e) => setBarberFilter(e.target.value)}
              className="form-control text-xs py-2"
            >
              <option value={ALL_BARBERS}>All Barbers</option>
              {barberNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </div>

      {rosterError ? <Alert tone="warning">{rosterError}</Alert> : null}

      {/* Selected Booking Detail Panel */}
      {selected ? (
        <section
          aria-label="Selected appointment details"
          className="p-4 rounded-xl bg-page border border-accent/30 space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-extrabold text-white">{selected.customerName}</h3>
                <StatusBadge tone={toneForAppointmentStatus(selected.status)}>
                  {selected.status}
                </StatusBadge>
              </div>
              <p className="text-xs text-zinc-300">
                <strong>{selected.serviceType}</strong> with{' '}
                <span className="text-accent">{selected.barberName}</span>
              </p>
              <p className="text-xs text-zinc-400">
                {formatLocalDate(selected.bookingDate)} · {formatTime12Hour(selected.bookingTime)} –{' '}
                {formatTime12Hour(selected.bookingEndTime)} · {selected.customerEmail} ·{' '}
                {selected.customerPhone}
              </p>
            </div>
            <button
              type="button"
              onClick={closeDetail}
              aria-label="Close appointment details"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 cursor-pointer"
            >
              <Icon icon={xIcon} className="size-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
            {canApproveSelected ? (
              <Button
                variant="primary"
                size="sm"
                disabled={busyId === selected.id}
                onClick={() => void handleStatus(selected, 'APPROVED')}
              >
                <Icon icon={checkIcon} className="size-3.5" />
                Approve
              </Button>
            ) : null}
            <Button
              variant="danger"
              size="sm"
              disabled={busyId === selected.id}
              onClick={() => {
                if (selected.status.toUpperCase() === 'APPROVED') {
                  setConfirmAction({ kind: 'revoke', entry: selected });
                } else {
                  void handleStatus(selected, 'DENIED');
                }
              }}
            >
              <Icon icon={xIcon} className="size-3.5" />
              {selected.status.toUpperCase() === 'APPROVED' ? 'Revoke & Decline' : 'Decline'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={busyId === selected.id}
              onClick={() => setConfirmAction({ kind: 'cancel', entry: selected })}
            >
              <Icon icon={trashIcon} className="size-3.5" />
              Cancel Appointment
            </Button>
          </div>
        </section>
      ) : null}

      {/* Calendar Grid */}
      {loadError ? (
        <EmptyState kind="error" title={loadError}>
          <Button variant="secondary" size="sm" onClick={() => void loadCalendar()}>
            Retry
          </Button>
        </EmptyState>
      ) : loading && loadedRangeKey !== rangeKey ? (
        <EmptyState kind="loading" title="Loading calendar…" />
      ) : columns.length === 0 ? (
        <EmptyState
          title="No barbers available for day view."
          description="Add a barber in Schedules & Time-Off or switch to Week view."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/10 bg-page">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead>
              <tr className="border-b border-white/10">
                <th className="w-20 px-3 py-2.5 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  Hour
                </th>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`px-3 py-2.5 text-xs font-extrabold border-l border-white/5 ${
                      col.today
                        ? 'text-accent bg-accent/5'
                        : col.closed
                          ? 'text-zinc-600 bg-white/[0.01]'
                          : 'text-zinc-200'
                    }`}
                  >
                    {view === 'week' ? (
                      <button
                        type="button"
                        onClick={() => openDay(col.key)}
                        aria-label={`Open ${col.label} ${col.detail} in day view`}
                        className="text-left hover:text-accent transition-colors cursor-pointer"
                      >
                        <span className="uppercase">{col.label}</span>{' '}
                        <span className="font-mono">{col.detail}</span>
                        {col.closed ? (
                          <span className="block text-[10px] font-normal text-zinc-600">
                            Closed
                          </span>
                        ) : null}
                      </button>
                    ) : (
                      <span>{col.label}</span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.hour} className="border-b border-white/5 last:border-0 align-top">
                  <th
                    scope="row"
                    className="px-3 py-3 text-[11px] font-mono font-semibold text-zinc-500 whitespace-nowrap"
                  >
                    {hourLabel(row.hour)}
                  </th>
                  {row.cells.map((cell, colIndex) => {
                    const col = columns[colIndex]!;
                    return (
                      <td
                        key={col.key}
                        className={`px-2 py-2 border-l border-white/5 min-w-[120px] ${
                          col.closed ? 'bg-white/[0.01]' : ''
                        }`}
                      >
                        <div className="space-y-1.5">
                          {cell.map((entry) => {
                            const isPending = entry.status.toUpperCase() === 'PENDING';
                            const isSelected = entry.id === selectedId;
                            return (
                              <button
                                key={entry.id}
                                type="button"
                                onClick={(e) => {
                                  openerRef.current = e.currentTarget;
                                  setSelectedId(isSelected ? null : entry.id);
                                }}
                                aria-pressed={isSelected}
                                className={`w-full text-left p-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                                  isPending
                                    ? 'bg-warning/10 border-warning/30 text-zinc-100 hover:border-warning'
                                    : 'bg-success/10 border-success/30 text-zinc-100 hover:border-success'
                                } ${isSelected ? 'ring-2 ring-accent' : ''}`}
                              >
                                <div className="flex items-center justify-between gap-1 font-mono text-[11px]">
                                  <span className="font-bold">
                                    {formatTime12Hour(entry.bookingTime)}
                                  </span>
                                  <span className="text-zinc-400">
                                    –{formatTime12Hour(entry.bookingEndTime)}
                                  </span>
                                </div>
                                <p className="font-bold text-white truncate mt-0.5">
                                  {entry.customerName}
                                </p>
                                <p className="text-[11px] text-zinc-300 truncate">
                                  {entry.serviceType}
                                </p>
                                {view === 'week' ? (
                                  <p className="text-[11px] text-accent truncate">
                                    {entry.barberName}
                                  </p>
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {confirmAction ? (
        <ConfirmDialog
          title={
            confirmAction.kind === 'revoke' ? 'Revoke Approved Appointment' : 'Cancel Appointment'
          }
          description={
            confirmAction.kind === 'revoke'
              ? `Revoke and decline the approved ${confirmAction.entry.serviceType} appointment for ${confirmAction.entry.customerName} on ${formatLocalDate(confirmAction.entry.bookingDate)} at ${formatTime12Hour(confirmAction.entry.bookingTime)}?`
              : `Cancel the ${confirmAction.entry.serviceType} appointment for ${confirmAction.entry.customerName} on ${formatLocalDate(confirmAction.entry.bookingDate)} at ${formatTime12Hour(confirmAction.entry.bookingTime)}?`
          }
          confirmLabel={confirmAction.kind === 'revoke' ? 'Revoke & Decline' : 'Cancel Appointment'}
          busy={busyId === confirmAction.entry.id}
          onConfirm={() =>
            confirmAction.kind === 'revoke'
              ? void handleStatus(confirmAction.entry, 'DENIED')
              : void handleCancelAppointment(confirmAction.entry)
          }
          onCancel={() => setConfirmAction(null)}
        />
      ) : null}
    </div>
  );
}
