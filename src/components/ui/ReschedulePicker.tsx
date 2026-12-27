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
  const [busySlotsState, setBusySlotsState] = useState<{
    key: string;
    busy: string[];
    error: string | null;
  }>({ key: '', busy: [], error: null });

  const dates = useMemo(
    () => rescheduleDates(now, rules, DEFAULT_TIME_SLOTS, dayCount, currentDate),
    [now, rules, dayCount, currentDate],
  );

  const activeDate = useMemo(() => {
    if (selectedDate && dates.includes(selectedDate)) return selectedDate;
    return dates[0] ?? '';
  }, [selectedDate, dates]);

  const requestKey =
    activeDate && (guestEmail === undefined || guestEmail.trim().length > 0)
      ? `${publicId}|${guestEmail?.trim() ?? ''}|${activeDate}`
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
          setBusySlotsState({ key: requestKey, busy, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setBusySlotsState({
            key: requestKey,
            busy: [],
            error: extractApiError(err, 'Could not check availability for this date.'),
          });
        }
      });

    return () => controller.abort();
  }, [requestKey, publicId, guestEmail, activeDate]);

  const loadingSlots = Boolean(requestKey) && busySlotsState.key !== requestKey;
  const slotsError = busySlotsState.key === requestKey ? busySlotsState.error : null;

  const availableSlots = useMemo(() => {
    const busy = busySlotsState.key === requestKey ? busySlotsState.busy : [];
    return activeDate ? openSlotsOn(activeDate, now, rules, DEFAULT_TIME_SLOTS, busy) : [];
  }, [activeDate, now, rules, busySlotsState, requestKey]);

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
      {slotsError ? <Alert tone="error">{slotsError}</Alert> : null}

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

      {dayCount < rules.maxAdvanceDays ? (
        <div>
          <button
            type="button"
            onClick={() =>
              setDayCount((c) => Math.min(c + RESCHEDULE_DAY_COUNT, rules.maxAdvanceDays))
            }
            className="text-xs font-semibold text-accent hover:underline cursor-pointer"
          >
            Show more dates
          </button>
        </div>
      ) : null}

      <div>
        {loadingSlots ? (
          <p className="text-xs text-zinc-400 py-2">Checking available times…</p>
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
          disabled={!activeDate || !effectiveTime || isUnchanged || isSubmitting}
          onClick={() => onConfirm(activeDate, effectiveTime)}
        >
          {isSubmitting ? 'Saving…' : 'Confirm Reschedule'}
        </Button>
      </div>
    </div>
  );
}
