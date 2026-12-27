'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Barber, BarberTimeOff, ScheduleDay } from '@/types/api';
import { barbersApi } from '@/lib/api/endpoints';
import { extractApiError } from '@/lib/api/validation';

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
 * Owns barber roster, per-barber weekly schedule, time-off list, and conflict-bound confirmation
 * flows so ordinary form submissions can NEVER implicitly cancel customer appointments.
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
  const [dayRows, setDayRows] = useState<DayRow[]>([]);
  const [timeOffList, setTimeOffList] = useState<BarberTimeOff[]>([]);

  const [scheduleConflicts, setScheduleConflicts] = useState<BoundConflictPreview | null>(null);
  const [timeOffConflicts, setTimeOffConflicts] = useState<BoundConflictPreview | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [savingTimeOff, setSavingTimeOff] = useState(false);

  const rosterAbortRef = useRef<AbortController | null>(null);
  const detailsAbortRef = useRef<AbortController | null>(null);

  const loadBarbers = useCallback(async () => {
    rosterAbortRef.current?.abort();
    const controller = new AbortController();
    rosterAbortRef.current = controller;
    setRosterLoading(true);
    try {
      const list = await barbersApi.listAdmin(controller.signal);
      if (controller.signal.aborted) return;
      setBarbers(list);
      setSelectedBarberIdState((prev) => prev ?? list[0]?.id ?? null);
      setRosterLoading(false);
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      setErrorMessage(extractApiError(err, 'Could not load barbers.'));
      setRosterLoading(false);
    }
  }, [setErrorMessage]);

  const loadBarberDetails = useCallback(async (barberId: number) => {
    detailsAbortRef.current?.abort();
    const controller = new AbortController();
    detailsAbortRef.current = controller;

    // Immediately clear stale state from the previous barber before awaiting the new response.
    setDetailsStatus('loading');
    setDetailsError(null);
    setScheduleConflicts(null);
    setTimeOffConflicts(null);
    setDayRows([]);
    setTimeOffList([]);
    setRevision('');

    try {
      const [schedule, timeOff] = await Promise.all([
        barbersApi.getSchedule(barberId, controller.signal),
        barbersApi.listTimeOff(barberId, controller.signal),
      ]);
      if (controller.signal.aborted) return;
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
      if (controller.signal.aborted) return;
      const msg = extractApiError(err, 'Could not load barber schedule.');
      setDetailsError(msg);
      setDetailsStatus('error');
    }
  }, []);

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
    setSelectedBarberIdState(id);
  }, []);

  const updateDayRow = useCallback((index: number, patch: Partial<DayRow>) => {
    setDayRows((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
    setScheduleConflicts(null);
  }, []);

  /**
   * Ordinary Save Schedule action: ALWAYS previews first and NEVER cancels conflicts without
   * explicit confirmation via `confirmSaveSchedule`.
   */
  const previewAndSaveSchedule = useCallback(async () => {
    if (selectedBarberId === null || detailsStatus !== 'ready') return;
    setErrorMessage(null);
    setSavingSchedule(true);
    const days = buildScheduleDays(dayRows);
    const fingerprint = scheduleFingerprint(selectedBarberId, revision, days);
    try {
      const preview = await barbersApi.previewSchedule(selectedBarberId, {
        days,
        expectedRevision: revision,
      });
      if (preview.conflictCount > 0) {
        setScheduleConflicts({
          barberId: selectedBarberId,
          fingerprint,
          count: preview.conflictCount,
          token: preview.conflictsRevision,
        });
        return;
      }

      const updated = await barbersApi.updateSchedule(selectedBarberId, {
        days,
        expectedRevision: revision,
        cancelConflictingAppointments: false,
      });
      setRevision(updated.revision);
      setScheduleConflicts(null);
      await reloadShopInfo();
      setSuccessMessage('Weekly schedule saved.');
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not update schedule.'));
    } finally {
      setSavingSchedule(false);
    }
  }, [
    selectedBarberId,
    detailsStatus,
    dayRows,
    revision,
    reloadShopInfo,
    setErrorMessage,
    setSuccessMessage,
  ]);

  const confirmSaveSchedule = useCallback(async () => {
    if (selectedBarberId === null || !scheduleConflicts) return;
    const days = buildScheduleDays(dayRows);
    const fingerprint = scheduleFingerprint(selectedBarberId, revision, days);
    if (
      scheduleConflicts.barberId !== selectedBarberId ||
      scheduleConflicts.fingerprint !== fingerprint
    ) {
      setScheduleConflicts(null);
      setErrorMessage('Schedule changed since preview. Please save again to re-check conflicts.');
      return;
    }

    setErrorMessage(null);
    setSavingSchedule(true);
    try {
      const cancelledCount = scheduleConflicts.count;
      const updated = await barbersApi.updateSchedule(selectedBarberId, {
        days,
        expectedRevision: revision,
        expectedConflicts: scheduleConflicts.token,
        cancelConflictingAppointments: true,
      });
      setRevision(updated.revision);
      setScheduleConflicts(null);
      await reloadShopInfo();
      setSuccessMessage(
        `Weekly schedule saved. ${cancelledCount} conflicting ${cancelledCount === 1 ? 'appointment' : 'appointments'} cancelled.`,
      );
    } catch (err) {
      setScheduleConflicts(null);
      setErrorMessage(extractApiError(err, 'Could not update schedule.'));
    } finally {
      setSavingSchedule(false);
    }
  }, [
    selectedBarberId,
    scheduleConflicts,
    dayRows,
    revision,
    reloadShopInfo,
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
      setErrorMessage(null);
      setSavingTimeOff(true);
      const basePayload = {
        startDate,
        endDate,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      };
      const fingerprint = timeOffFingerprint(selectedBarberId, startDate, endDate, reason);

      try {
        const preview = await barbersApi.previewTimeOff(selectedBarberId, basePayload);
        if (preview.conflictCount > 0) {
          setTimeOffConflicts({
            barberId: selectedBarberId,
            fingerprint,
            count: preview.conflictCount,
            token: preview.conflictsRevision,
          });
          return false;
        }

        await barbersApi.addTimeOff(selectedBarberId, basePayload);
        setTimeOffConflicts(null);
        setSuccessMessage('Time-off entry added.');
        await loadBarberDetails(selectedBarberId);
        return true;
      } catch (err) {
        setErrorMessage(extractApiError(err, 'Could not save time-off entry.'));
        return false;
      } finally {
        setSavingTimeOff(false);
      }
    },
    [selectedBarberId, detailsStatus, loadBarberDetails, setErrorMessage, setSuccessMessage],
  );

  const confirmAddTimeOff = useCallback(
    async (startDate: string, endDate: string, reason: string): Promise<boolean> => {
      if (selectedBarberId === null || !timeOffConflicts) return false;
      const fingerprint = timeOffFingerprint(selectedBarberId, startDate, endDate, reason);
      if (
        timeOffConflicts.barberId !== selectedBarberId ||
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
        await barbersApi.addTimeOff(selectedBarberId, {
          startDate,
          endDate,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
          expectedConflicts: timeOffConflicts.token,
        });
        setTimeOffConflicts(null);
        setSuccessMessage(
          `Time-off added. ${cancelledCount} conflicting ${cancelledCount === 1 ? 'appointment' : 'appointments'} cancelled and affected customers notified.`,
        );
        await loadBarberDetails(selectedBarberId);
        return true;
      } catch (err) {
        setTimeOffConflicts(null);
        setErrorMessage(extractApiError(err, 'Could not save time-off entry.'));
        return false;
      } finally {
        setSavingTimeOff(false);
      }
    },
    [selectedBarberId, timeOffConflicts, loadBarberDetails, setErrorMessage, setSuccessMessage],
  );

  const deleteTimeOff = useCallback(
    async (timeOffId: number) => {
      if (selectedBarberId === null) return;
      setErrorMessage(null);
      try {
        await barbersApi.deleteTimeOff(selectedBarberId, timeOffId);
        setSuccessMessage('Time-off entry removed.');
        await loadBarberDetails(selectedBarberId);
      } catch (err) {
        setErrorMessage(extractApiError(err, 'Could not delete time-off entry.'));
      }
    },
    [selectedBarberId, loadBarberDetails, setErrorMessage, setSuccessMessage],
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
