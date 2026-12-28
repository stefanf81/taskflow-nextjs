'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_TIME_SLOTS,
  openSlotsOn,
  rescheduleDates,
  RESCHEDULE_DAY_COUNT,
} from '@taskflow/domain';
import { appointmentsApi } from '@/lib/api/endpoints';
import { extractApiError } from '@/lib/api/validation';
import { useShopClock } from '@/lib/shop/shop-context';
import { formatLocalDate, formatTime12Hour, parseLocalDate } from '@/lib/time-utils';
import { Alert } from './Alert';
import { Button } from './Button';

const WEEKDAY_SHORT = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
const MONTH_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short' });

interface ReschedulePickerProps {
  publicId: string;
  /** Provide for guest reschedule (uses POST availability with email in body). Omit for signed-in customer. */
  guestEmail?: string;
  currentDate?: string;
  currentTime?: string;
  isSubmitting?: boolean;
  errorMessage?: string | null;
  onConfirm: (date: string, time: string) => void;
  onCancel: () => void;
}

type AvailabilityStatus = 'idle' | 'loading' | 'ready' | 'error';

interface AvailabilityState {
  key: string;
  status: AvailabilityStatus;
  busy: string[];
  error: string | null;
}

export function ReschedulePicker({
  publicId,
  guestEmail,
  currentDate = '',
  currentTime = '',
  isSubmitting = false,
  errorMessage = null,
  onConfirm,
  onCancel,
}: ReschedulePickerProps) {
  const { now, rules } = useShopClock();
  const [dayCount, setDayCount] = useState(RESCHEDULE_DAY_COUNT);
  const [selectedDate, setSelectedDate] = useState(currentDate);
  const [selectedTime, setSelectedTime] = useState('');
  const [expiredNotice, setExpiredNotice] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [availability, setAvailability] = useState<AvailabilityState>({
    key: '',
    status: 'idle',
    busy: [],
    error: null,
  });

  const allDates = useMemo(
    () => rescheduleDates(now, rules, DEFAULT_TIME_SLOTS, rules.maxAdvanceDays + 1, currentDate),
    [now, rules, currentDate],
  );

  const dates = useMemo(() => allDates.slice(0, dayCount), [allDates, dayCount]);

  const dateExpired = selectedDate !== '' && !dates.includes(selectedDate);

  useEffect(() => {
    if (!dateExpired) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setSelectedDate('');
      setSelectedTime('');
      setExpiredNotice(
        'The selected date is no longer available. Please choose another date and time.',
      );
    });
    return () => {
      cancelled = true;
    };
  }, [dateExpired]);

  const activeDate = useMemo(() => {
    if (selectedDate && dates.includes(selectedDate)) return selectedDate;
    if (dateExpired) return '';
    return dates[0] ?? '';
  }, [selectedDate, dates, dateExpired]);

  const requestKey =
    activeDate && (guestEmail === undefined || guestEmail.trim().length > 0)
      ? `${publicId}|${guestEmail?.trim() ?? ''}|${activeDate}|${retryTick}`
      : '';

  useEffect(() => {
    if (!requestKey || !activeDate) return;

    const controller = new AbortController();
    const request =
      guestEmail !== undefined
        ? appointmentsApi.getPublicRescheduleAvailability(
            publicId,
            guestEmail.trim(),
            activeDate,
            controller.signal,
          )
        : appointmentsApi.getCustomerRescheduleAvailability(
            publicId,
            activeDate,
            controller.signal,
          );

    request
      .then((busy) => {
        if (!controller.signal.aborted) {
          setAvailability({ key: requestKey, status: 'ready', busy, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setAvailability({
            key: requestKey,
            status: 'error',
            busy: [],
            error: extractApiError(err, 'Could not check availability for this date.'),
          });
        }
      });

    return () => controller.abort();
  }, [requestKey, publicId, guestEmail, activeDate]);

  const isCurrent = availability.key === requestKey;
  const status: AvailabilityStatus = !requestKey
    ? 'idle'
    : isCurrent
      ? availability.status
      : 'loading';
  const slotsError = status === 'error' ? availability.error : null;

  // Never compute selectable slots when availability failed or is still loading.
  const availableSlots = useMemo(() => {
    if (status !== 'ready' || !activeDate) return [];
    return openSlotsOn(activeDate, now, rules, DEFAULT_TIME_SLOTS, availability.busy);
  }, [status, activeDate, now, rules, availability.busy]);

  const effectiveTime = availableSlots.includes(selectedTime) ? selectedTime : '';
  const isUnchanged = activeDate === currentDate && effectiveTime === currentTime;

  return (
    <div className="mt-4 p-4 rounded-xl bg-page border border-white/10 space-y-4 animate-fadeIn">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wider text-accent">
          Choose a new date &amp; time
        </p>
        {activeDate ? (
          <span className="text-xs text-zinc-400">{formatLocalDate(activeDate)}</span>
        ) : null}
      </div>

      {errorMessage ? <Alert tone="error">{errorMessage}</Alert> : null}
      {expiredNotice ? (
        <Alert tone="warning" dismissible onDismiss={() => setExpiredNotice(null)}>
          {expiredNotice}
        </Alert>
      ) : null}
      {slotsError ? (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" size="sm" onClick={() => setRetryTick((n) => n + 1)}>
              Retry
            </Button>
          }
        >
          {slotsError}
        </Alert>
      ) : null}

      <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
        {dates.map((dateStr) => {
          const parsed = parseLocalDate(dateStr);
          const selected = dateStr === activeDate;
          return (
            <button
              key={dateStr}
              type="button"
              onClick={() => {
                setSelectedDate(dateStr);
                setSelectedTime('');
                setExpiredNotice(null);
              }}
              aria-pressed={selected}
              className={`slot-picker-btn date-chip-btn cursor-pointer ${selected ? 'slot-selected' : ''}`}
            >
              <span className="date-chip-weekday">{WEEKDAY_SHORT.format(parsed)}</span>
              <span className="date-chip-day">{parsed.getDate()}</span>
              <span className="date-chip-month">{MONTH_SHORT.format(parsed)}</span>
            </button>
          );
        })}
      </div>

      {dates.length < allDates.length ? (
        <div>
          <button
            type="button"
            onClick={() => setDayCount((c) => Math.min(c + RESCHEDULE_DAY_COUNT, allDates.length))}
            className="text-xs font-semibold text-accent hover:underline cursor-pointer"
          >
            Show more dates
          </button>
        </div>
      ) : null}

      <div>
        {status === 'loading' ? (
          <p className="text-xs text-zinc-400 py-2">Checking available times…</p>
        ) : status === 'error' ? (
          <p className="text-xs text-zinc-400 py-2">
            Availability could not be verified. Retry before choosing a time.
          </p>
        ) : availableSlots.length === 0 ? (
          <p className="text-xs text-zinc-400 py-2">
            No open time slots on this date. Try another day.
          </p>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {availableSlots.map((slot) => {
              const selected = slot === effectiveTime;
              return (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setSelectedTime(slot)}
                  aria-pressed={selected}
                  className={`slot-picker-btn time-slot-btn ${selected ? 'slot-selected' : ''}`}
                >
                  {formatTime12Hour(slot)}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/10">
        <Button variant="secondary" size="sm" onClick={onCancel} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={
            status !== 'ready' || !activeDate || !effectiveTime || isUnchanged || isSubmitting
          }
          onClick={() => onConfirm(activeDate, effectiveTime)}
        >
          {isSubmitting ? 'Saving…' : 'Confirm Reschedule'}
        </Button>
      </div>
    </div>
  );
}
