'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Barber, BarberTimeOff, ScheduleDay } from '@/types/api';
import { barbersApi } from '@/lib/api/endpoints';
import { ApiError, extractApiError } from '@/lib/api/validation';

export const WEEKDAYS = [
  { dayOfWeek: 1, label: 'Monday' },
  { dayOfWeek: 2, label: 'Tuesday' },
  { dayOfWeek: 3, label: 'Wednesday' },
  { dayOfWeek: 4, label: 'Thursday' },
  { dayOfWeek: 5, label: 'Friday' },
  { dayOfWeek: 6, label: 'Saturday' },
  { dayOfWeek: 7, label: 'Sunday' },
] as const;

export interface DayRow {
  dayOfWeek: number;
  enabled: boolean;
  opens: string;
  closes: string;
}

export interface BoundConflictPreview {
  barberId: number;
  fingerprint: string;
  count: number;
  token: string;
}

export type DetailsStatus = 'idle' | 'loading' | 'ready' | 'error';

export function buildScheduleDays(rows: readonly DayRow[]): ScheduleDay[] {
  return rows
    .filter((r) => r.enabled)
    .map((r) => ({ dayOfWeek: r.dayOfWeek, opens: r.opens, closes: r.closes }));
}

export function scheduleFingerprint(
  barberId: number,
  revision: string,
  days: readonly ScheduleDay[],
) {
  return JSON.stringify({ barberId, revision, days });
}

export function timeOffFingerprint(
  barberId: number,
  startDate: string,
  endDate: string,
  reason: string,
) {
  return JSON.stringify({ barberId, startDate, endDate, reason: reason.trim() });
}

interface UseScheduleEditorOptions {
  reloadShopInfo: () => Promise<void>;
  setErrorMessage: (msg: string | null) => void;
  setSuccessMessage: (msg: string | null) => void;
}

/**
 * Owns barber roster, per-barber weekly schedule, time-off list, revision-conflict recovery, and
 * generation-bound mutations so switching barbers mid-flight never overwrites the selected barber.
 */
export function useScheduleEditor({
  reloadShopInfo,
  setErrorMessage,
  setSuccessMessage,
}: UseScheduleEditorOptions) {
  const [barbers, setBarbers] = useState<Barber[]>([]);
  const [selectedBarberId, setSelectedBarberIdState] = useState<number | null>(null);
  const [rosterLoading, setRosterLoading] = useState(true);

  const [detailsStatus, setDetailsStatus] = useState<DetailsStatus>('idle');
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [revision, setRevision] = useState('');
  const [revisionConflict, setRevisionConflict] = useState(false);
  const [dayRows, setDayRows] = useState<DayRow[]>([]);
  const [timeOffList, setTimeOffList] = useState<BarberTimeOff[]>([]);

  const [scheduleConflicts, setScheduleConflicts] = useState<BoundConflictPreview | null>(null);
  const [timeOffConflicts, setTimeOffConflicts] = useState<BoundConflictPreview | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [savingTimeOff, setSavingTimeOff] = useState(false);

  const rosterAbortRef = useRef<AbortController | null>(null);
  const detailsAbortRef = useRef<AbortController | null>(null);
  const selectedBarberIdRef = useRef<number | null>(null);
  const detailsGenerationRef = useRef(0);

  const isCurrentContext = useCallback((barberId: number, generation: number) => {
    return selectedBarberIdRef.current === barberId && detailsGenerationRef.current === generation;
  }, []);

  const loadBarbers = useCallback(async () => {
    rosterAbortRef.current?.abort();
    const controller = new AbortController();
    rosterAbortRef.current = controller;
    setRosterLoading(true);
    try {
      const list = await barbersApi.listAdmin(controller.signal);
      if (controller.signal.aborted) return;
      setBarbers(list);
      setSelectedBarberIdState((prev) => {
        const next = prev ?? list[0]?.id ?? null;
        selectedBarberIdRef.current = next;
        return next;
      });
      setRosterLoading(false);
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      setErrorMessage(extractApiError(err, 'Could not load barbers.'));
      setRosterLoading(false);
    }
  }, [setErrorMessage]);

  const loadBarberDetails = useCallback(
    async (barberId: number) => {
      // Never let an obsolete reload for a non-selected barber cancel the active barber's request.
      if (selectedBarberIdRef.current !== null && selectedBarberIdRef.current !== barberId) {
        return;
      }
      detailsAbortRef.current?.abort();
      const controller = new AbortController();
      detailsAbortRef.current = controller;
      const generation = ++detailsGenerationRef.current;

      // Immediately clear stale state from the previous barber before awaiting the new response.
      setDetailsStatus('loading');
      setDetailsError(null);
      setScheduleConflicts(null);
      setTimeOffConflicts(null);
      setRevisionConflict(false);
      setSavingSchedule(false);
      setSavingTimeOff(false);
      setDayRows([]);
      setTimeOffList([]);
      setRevision('');

      try {
        const [schedule, timeOff] = await Promise.all([
          barbersApi.getSchedule(barberId, controller.signal),
          barbersApi.listTimeOff(barberId, controller.signal),
        ]);
        if (controller.signal.aborted || !isCurrentContext(barberId, generation)) return;
        setRevision(schedule.revision);
        setDayRows(
          WEEKDAYS.map((w) => {
            const match = schedule.days.find((d) => d.dayOfWeek === w.dayOfWeek);
            return {
              dayOfWeek: w.dayOfWeek,
              enabled: Boolean(match),
              opens: match?.opens ?? '09:00',
              closes: match?.closes ?? '17:00',
            };
          }),
        );
        setTimeOffList(timeOff);
        setDetailsStatus('ready');
      } catch (err: unknown) {
        if (controller.signal.aborted || !isCurrentContext(barberId, generation)) return;
        const msg = extractApiError(err, 'Could not load barber schedule.');
        setDetailsError(msg);
        setDetailsStatus('error');
      }
    },
    [isCurrentContext],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadBarbers();
    });
    return () => {
      active = false;
      rosterAbortRef.current?.abort();
    };
  }, [loadBarbers]);

  useEffect(() => {
    selectedBarberIdRef.current = selectedBarberId;
    if (selectedBarberId === null) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadBarberDetails(selectedBarberId);
    });
    return () => {
      active = false;
      detailsAbortRef.current?.abort();
    };
  }, [selectedBarberId, loadBarberDetails]);

  const selectBarber = useCallback((id: number) => {
    // Clicking the already-selected barber must not invalidate its in-flight details load:
    // React would bail out of the identical state update and never start a replacement request.
    if (selectedBarberIdRef.current === id) return;
    selectedBarberIdRef.current = id;
    detailsGenerationRef.current += 1;
    setSelectedBarberIdState(id);
  }, []);

  const updateDayRow = useCallback((index: number, patch: Partial<DayRow>) => {
    setDayRows((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
    setScheduleConflicts(null);
  }, []);

  const reloadAfterConflict = useCallback(async () => {
    if (selectedBarberId === null) return;
    setRevisionConflict(false);
    setErrorMessage(null);
    await loadBarberDetails(selectedBarberId);
  }, [selectedBarberId, loadBarberDetails, setErrorMessage]);

  /**
   * Ordinary Save Schedule action: ALWAYS previews first and NEVER cancels conflicts without
   * explicit confirmation via `confirmSaveSchedule`.
   */
  const previewAndSaveSchedule = useCallback(async () => {
    if (selectedBarberId === null || detailsStatus !== 'ready') return;
    const targetBarberId = selectedBarberId;
    const generation = detailsGenerationRef.current;
    setErrorMessage(null);
    setRevisionConflict(false);
    setSavingSchedule(true);
    const days = buildScheduleDays(dayRows);
    const fingerprint = scheduleFingerprint(targetBarberId, revision, days);
    try {
      const preview = await barbersApi.previewSchedule(targetBarberId, {
        days,
        expectedRevision: revision,
      });
      if (!isCurrentContext(targetBarberId, generation)) return;
      if (preview.conflictCount > 0) {
        setScheduleConflicts({
          barberId: targetBarberId,
          fingerprint,
          count: preview.conflictCount,
          token: preview.conflictsRevision,
        });
        return;
      }

      const updated = await barbersApi.updateSchedule(targetBarberId, {
        days,
        expectedRevision: revision,
        cancelConflictingAppointments: false,
      });
      if (!isCurrentContext(targetBarberId, generation)) return;
      setRevision(updated.revision);
      setScheduleConflicts(null);
      await reloadShopInfo();
      if (!isCurrentContext(targetBarberId, generation)) return;
      setSuccessMessage('Weekly schedule saved.');
    } catch (err) {
      if (!isCurrentContext(targetBarberId, generation)) return;
      if (err instanceof ApiError && err.status === 409) {
        setRevisionConflict(true);
        setScheduleConflicts(null);
        setErrorMessage(
          'This barber’s schedule was updated elsewhere. Reload the latest schedule before saving again.',
        );
      } else {
        setErrorMessage(extractApiError(err, 'Could not update schedule.'));
      }
    } finally {
      if (isCurrentContext(targetBarberId, generation)) {
        setSavingSchedule(false);
      }
    }
  }, [
    selectedBarberId,
    detailsStatus,
    dayRows,
    revision,
    reloadShopInfo,
    isCurrentContext,
    setErrorMessage,
    setSuccessMessage,
  ]);

  const confirmSaveSchedule = useCallback(async () => {
    if (selectedBarberId === null || !scheduleConflicts) return;
    const targetBarberId = selectedBarberId;
    const generation = detailsGenerationRef.current;
    const days = buildScheduleDays(dayRows);
    const fingerprint = scheduleFingerprint(targetBarberId, revision, days);
    if (
      scheduleConflicts.barberId !== targetBarberId ||
      scheduleConflicts.fingerprint !== fingerprint
    ) {
      setScheduleConflicts(null);
      setErrorMessage('Schedule changed since preview. Please save again to re-check conflicts.');
      return;
    }

    setErrorMessage(null);
    setRevisionConflict(false);
    setSavingSchedule(true);
    try {
      const cancelledCount = scheduleConflicts.count;
      const updated = await barbersApi.updateSchedule(targetBarberId, {
        days,
        expectedRevision: revision,
        expectedConflicts: scheduleConflicts.token,
        cancelConflictingAppointments: true,
      });
      if (!isCurrentContext(targetBarberId, generation)) return;
      setRevision(updated.revision);
      setScheduleConflicts(null);
      await reloadShopInfo();
      if (!isCurrentContext(targetBarberId, generation)) return;
      setSuccessMessage(
        `Weekly schedule saved. ${cancelledCount} conflicting ${cancelledCount === 1 ? 'appointment' : 'appointments'} cancelled.`,
      );
    } catch (err) {
      if (!isCurrentContext(targetBarberId, generation)) return;
      setScheduleConflicts(null);
      if (err instanceof ApiError && err.status === 409) {
        setRevisionConflict(true);
        setErrorMessage(
          'This barber’s schedule or bookings changed since your preview. Reload the latest schedule and re-check conflicts.',
        );
      } else {
        setErrorMessage(extractApiError(err, 'Could not update schedule.'));
      }
    } finally {
      if (isCurrentContext(targetBarberId, generation)) {
        setSavingSchedule(false);
      }
    }
  }, [
    selectedBarberId,
    scheduleConflicts,
    dayRows,
    revision,
    reloadShopInfo,
    isCurrentContext,
    setErrorMessage,
    setSuccessMessage,
  ]);

  /**
   * Ordinary Add Time-Off submit: ALWAYS previews first and NEVER submits `expectedConflicts`
   * even if a previous preview is still visible on screen.
   */
  const previewAndAddTimeOff = useCallback(
    async (startDate: string, endDate: string, reason: string): Promise<boolean> => {
      if (selectedBarberId === null || detailsStatus !== 'ready') return false;
      const targetBarberId = selectedBarberId;
      const generation = detailsGenerationRef.current;
      setErrorMessage(null);
      setSavingTimeOff(true);
      const basePayload = {
        startDate,
        endDate,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      };
      const fingerprint = timeOffFingerprint(targetBarberId, startDate, endDate, reason);

      try {
        const preview = await barbersApi.previewTimeOff(targetBarberId, basePayload);
        if (!isCurrentContext(targetBarberId, generation)) return false;
        if (preview.conflictCount > 0) {
          setTimeOffConflicts({
            barberId: targetBarberId,
            fingerprint,
            count: preview.conflictCount,
            token: preview.conflictsRevision,
          });
          return false;
        }

        await barbersApi.addTimeOff(targetBarberId, basePayload);
        if (!isCurrentContext(targetBarberId, generation)) return false;
        setTimeOffConflicts(null);
        setSuccessMessage('Time-off entry added.');
        await loadBarberDetails(targetBarberId);
        return true;
      } catch (err) {
        if (!isCurrentContext(targetBarberId, generation)) return false;
        setErrorMessage(extractApiError(err, 'Could not save time-off entry.'));
        return false;
      } finally {
        if (isCurrentContext(targetBarberId, generation)) {
          setSavingTimeOff(false);
        }
      }
    },
    [
      selectedBarberId,
      detailsStatus,
      loadBarberDetails,
      isCurrentContext,
      setErrorMessage,
      setSuccessMessage,
    ],
  );

  const confirmAddTimeOff = useCallback(
    async (startDate: string, endDate: string, reason: string): Promise<boolean> => {
      if (selectedBarberId === null || !timeOffConflicts) return false;
      const targetBarberId = selectedBarberId;
      const generation = detailsGenerationRef.current;
      const fingerprint = timeOffFingerprint(targetBarberId, startDate, endDate, reason);
      if (
        timeOffConflicts.barberId !== targetBarberId ||
        timeOffConflicts.fingerprint !== fingerprint
      ) {
        setTimeOffConflicts(null);
        setErrorMessage('Time-off range changed since preview. Please submit again to re-check.');
        return false;
      }

      setErrorMessage(null);
      setSavingTimeOff(true);
      const cancelledCount = timeOffConflicts.count;
      try {
        await barbersApi.addTimeOff(targetBarberId, {
          startDate,
          endDate,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
          expectedConflicts: timeOffConflicts.token,
        });
        if (!isCurrentContext(targetBarberId, generation)) return false;
        setTimeOffConflicts(null);
        setSuccessMessage(
          `Time-off added. ${cancelledCount} conflicting ${cancelledCount === 1 ? 'appointment' : 'appointments'} cancelled and affected customers notified.`,
        );
        await loadBarberDetails(targetBarberId);
        return true;
      } catch (err) {
        if (!isCurrentContext(targetBarberId, generation)) return false;
        setTimeOffConflicts(null);
        setErrorMessage(extractApiError(err, 'Could not save time-off entry.'));
        return false;
      } finally {
        if (isCurrentContext(targetBarberId, generation)) {
          setSavingTimeOff(false);
        }
      }
    },
    [
      selectedBarberId,
      timeOffConflicts,
      loadBarberDetails,
      isCurrentContext,
      setErrorMessage,
      setSuccessMessage,
    ],
  );

  const deleteTimeOff = useCallback(
    async (timeOffId: number) => {
      if (selectedBarberId === null) return;
      const targetBarberId = selectedBarberId;
      const generation = detailsGenerationRef.current;
      setErrorMessage(null);
      try {
        await barbersApi.deleteTimeOff(targetBarberId, timeOffId);
        if (!isCurrentContext(targetBarberId, generation)) return;
        setSuccessMessage('Time-off entry removed.');
        await loadBarberDetails(targetBarberId);
      } catch (err) {
        if (!isCurrentContext(targetBarberId, generation)) return;
        setErrorMessage(extractApiError(err, 'Could not delete time-off entry.'));
      }
    },
    [selectedBarberId, loadBarberDetails, isCurrentContext, setErrorMessage, setSuccessMessage],
  );

  return {
    barbers,
    selectedBarberId,
    selectBarber,
    rosterLoading,
    loadBarbers,
    detailsStatus: selectedBarberId === null ? 'idle' : detailsStatus,
    detailsError,
    loadBarberDetails,
    revisionConflict,
    reloadAfterConflict,
    dayRows,
    updateDayRow,
    timeOffList,
    scheduleConflicts,
    setScheduleConflicts,
    timeOffConflicts,
    setTimeOffConflicts,
    savingSchedule,
    savingTimeOff,
    previewAndSaveSchedule,
    confirmSaveSchedule,
    previewAndAddTimeOff,
    confirmAddTimeOff,
    deleteTimeOff,
  };
}
