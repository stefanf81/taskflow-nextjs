'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_TIME_SLOTS, openSlotsOn, type ShopRules, type WallClock } from '@taskflow/domain';
import { appointmentsApi } from '@/lib/api/endpoints';
import { extractApiError } from '@/lib/api/validation';

export type AvailabilityStatus = 'idle' | 'loading' | 'ready' | 'error';

interface AvailabilitySnapshot {
  key: string;
  status: AvailabilityStatus;
  busy: string[];
  error: string | null;
}

export interface UseBookingAvailabilityResult {
  status: AvailabilityStatus;
  busySlots: string[];
  openSlots: string[];
  error: string | null;
  retry: () => void;
}

/**
 * Fetches busy time slots for a barber/date/service combination with explicit loading, ready, and
 * error states. Never falls back to an empty busy list when availability fails.
 */
export function useBookingAvailability(
  active: boolean,
  barberName: string,
  bookingDate: string,
  serviceName: string | undefined,
  now: WallClock,
  rules: ShopRules,
): UseBookingAvailabilityResult {
  const [retryTick, setRetryTick] = useState(0);
  const [snapshot, setSnapshot] = useState<AvailabilitySnapshot>({
    key: '',
    status: 'idle',
    busy: [],
    error: null,
  });

  const requestKey =
    active && bookingDate ? `${barberName}|${bookingDate}|${serviceName ?? ''}|${retryTick}` : '';

  useEffect(() => {
    if (!requestKey || !bookingDate) return;
    const controller = new AbortController();

    appointmentsApi
      .getBusySlots(barberName, bookingDate, serviceName, controller.signal)
      .then((busy) => {
        if (!controller.signal.aborted) {
          setSnapshot({ key: requestKey, status: 'ready', busy, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setSnapshot({
            key: requestKey,
            status: 'error',
            busy: [],
            error: extractApiError(err, 'Could not check availability right now. Please retry.'),
          });
        }
      });

    return () => controller.abort();
  }, [requestKey, barberName, bookingDate, serviceName]);

  const status: AvailabilityStatus = !requestKey
    ? 'idle'
    : snapshot.key === requestKey
      ? snapshot.status
      : 'loading';

  const busySlots = useMemo(
    () => (status === 'ready' ? snapshot.busy : []),
    [status, snapshot.busy],
  );

  const openSlots = useMemo(() => {
    if (status !== 'ready' || !bookingDate) return [];
    return openSlotsOn(bookingDate, now, rules, DEFAULT_TIME_SLOTS, busySlots);
  }, [status, bookingDate, now, rules, busySlots]);

  const retry = useCallback(() => {
    setRetryTick((n) => n + 1);
  }, []);

  return {
    status,
    busySlots,
    openSlots,
    error: status === 'error' ? snapshot.error : null,
    retry,
  };
}
