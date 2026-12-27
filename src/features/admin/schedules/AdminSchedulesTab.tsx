'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Barber, BarberTimeOff, ScheduleDay } from '@/types/api';
import { barbersApi } from '@/lib/api/endpoints';
import { extractApiError } from '@/lib/api/validation';
import { useShopClock } from '@/lib/shop/shop-context';
import { formatLocalDate } from '@/lib/time-utils';
import { useFlash } from '@/lib/ui/flash-context';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';

const WEEKDAYS = [
  { dayOfWeek: 1, label: 'Monday' },
  { dayOfWeek: 2, label: 'Tuesday' },
  { dayOfWeek: 3, label: 'Wednesday' },
  { dayOfWeek: 4, label: 'Thursday' },
  { dayOfWeek: 5, label: 'Friday' },
  { dayOfWeek: 6, label: 'Saturday' },
  { dayOfWeek: 7, label: 'Sunday' },
] as const;

interface DayRow {
  dayOfWeek: number;
  enabled: boolean;
  opens: string;
  closes: string;
}

export function AdminSchedulesTab() {
  const { reloadShopInfo } = useShopClock();
  const { setErrorMessage, setSuccessMessage } = useFlash();

  const [barbers, setBarbers] = useState<Barber[]>([]);
  const [selectedBarberId, setSelectedBarberId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  // Add barber form
  const [newBarberName, setNewBarberName] = useState('');
  const [newBarberEmail, setNewBarberEmail] = useState('');
  const [newBarberPhone, setNewBarberPhone] = useState('');
  const [creatingBarber, setCreatingBarber] = useState(false);

  // Weekly schedule
  const [revision, setRevision] = useState('');
  const [dayRows, setDayRows] = useState<DayRow[]>([]);
  const [scheduleConflicts, setScheduleConflicts] = useState<{
    count: number;
    token: string;
  } | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Time-off
  const [timeOffList, setTimeOffList] = useState<BarberTimeOff[]>([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');
  const [timeOffConflicts, setTimeOffConflicts] = useState<{ count: number; token: string } | null>(
    null,
  );
  const [savingTimeOff, setSavingTimeOff] = useState(false);

  const [barbersTick, setBarbersTick] = useState(0);
  const [detailsTick, setDetailsTick] = useState(0);

  const loadBarbers = useCallback(async () => {
    setBarbersTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    barbersApi
      .listAdmin(controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        setBarbers(list);
        setSelectedBarberId((prev) => prev ?? list[0]?.id ?? null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setErrorMessage(extractApiError(err, 'Could not load barbers.'));
        setLoading(false);
      });
    return () => controller.abort();
  }, [barbersTick, setErrorMessage]);

  const loadBarberDetails = useCallback(async (_barberId: number) => {
    setDetailsTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (selectedBarberId === null) return;
    const controller = new AbortController();
    Promise.all([
      barbersApi.getSchedule(selectedBarberId, controller.signal),
      barbersApi.listTimeOff(selectedBarberId, controller.signal),
    ])
      .then(([schedule, timeOff]) => {
        if (controller.signal.aborted) return;
        setScheduleConflicts(null);
        setTimeOffConflicts(null);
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
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setErrorMessage(extractApiError(err, 'Could not load barber schedule.'));
      });
    return () => controller.abort();
  }, [selectedBarberId, detailsTick, setErrorMessage]);

  async function handleCreateBarber(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setCreatingBarber(true);
    try {
      const created = await barbersApi.createBarber({
        name: newBarberName.trim(),
        ...(newBarberEmail.trim() ? { email: newBarberEmail.trim() } : {}),
        ...(newBarberPhone.trim() ? { phone: newBarberPhone.trim() } : {}),
      });
      setNewBarberName('');
      setNewBarberEmail('');
      setNewBarberPhone('');
      setSuccessMessage(`Added barber ${created.name}.`);
      await loadBarbers();
      setSelectedBarberId(created.id);
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not add barber.'));
    } finally {
      setCreatingBarber(false);
    }
  }

  function buildScheduleDays(): ScheduleDay[] {
    return dayRows
      .filter((r) => r.enabled)
      .map((r) => ({ dayOfWeek: r.dayOfWeek, opens: r.opens, closes: r.closes }));
  }

  async function handleSaveSchedule(confirmCancelConflicts = false) {
    if (selectedBarberId === null) return;
    setErrorMessage(null);
    setSavingSchedule(true);
    const days = buildScheduleDays();
    try {
      if (!confirmCancelConflicts && !scheduleConflicts) {
        const preview = await barbersApi.previewSchedule(selectedBarberId, {
          days,
          expectedRevision: revision,
        });
        if (preview.conflictCount > 0) {
          setScheduleConflicts({
            count: preview.conflictCount,
            token: preview.conflictsRevision,
          });
          setSavingSchedule(false);
          return;
        }
      }

      const updated = await barbersApi.updateSchedule(selectedBarberId, {
        days,
        expectedRevision: revision,
        ...(scheduleConflicts
          ? {
              expectedConflicts: scheduleConflicts.token,
              cancelConflictingAppointments: confirmCancelConflicts,
            }
          : {}),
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
  }

  async function handleAddTimeOff(event: FormEvent, confirmed = false) {
    event.preventDefault();
    if (selectedBarberId === null) return;
    setErrorMessage(null);
    setSavingTimeOff(true);
    const basePayload = {
      startDate,
      endDate,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    };
    try {
      if (!confirmed && !timeOffConflicts) {
        const preview = await barbersApi.previewTimeOff(selectedBarberId, basePayload);
        if (preview.conflictCount > 0) {
          setTimeOffConflicts({
            count: preview.conflictCount,
            token: preview.conflictsRevision,
          });
          setSavingTimeOff(false);
          return;
        }
      }
      await barbersApi.addTimeOff(selectedBarberId, {
        ...basePayload,
        ...(timeOffConflicts ? { expectedConflicts: timeOffConflicts.token } : {}),
      });
      setStartDate('');
      setEndDate('');
      setReason('');
      setTimeOffConflicts(null);
      setSuccessMessage('Time-off entry added.');
      await loadBarberDetails(selectedBarberId);
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not save time-off entry.'));
    } finally {
      setSavingTimeOff(false);
    }
  }

  async function handleDeleteTimeOff(timeOffId: number) {
    if (selectedBarberId === null) return;
    setErrorMessage(null);
    try {
      await barbersApi.deleteTimeOff(selectedBarberId, timeOffId);
      setSuccessMessage('Time-off entry removed.');
      await loadBarberDetails(selectedBarberId);
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not delete time-off entry.'));
    }
  }

  return (
    <div className="space-y-8">
      {/* Add Barber */}
      <section className="space-y-3">
        <h2 className="text-lg font-black uppercase tracking-tight text-white">Barber Roster</h2>
        <form
          onSubmit={handleCreateBarber}
          className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <input
            type="text"
            required
            aria-label="Barber name"
            value={newBarberName}
            onChange={(e) => setNewBarberName(e.target.value)}
            placeholder="Barber name"
            className="form-control"
          />
          <input
            type="email"
            aria-label="Barber email"
            value={newBarberEmail}
            onChange={(e) => setNewBarberEmail(e.target.value)}
            placeholder="Email (optional)"
            className="form-control"
          />
          <input
            type="tel"
            aria-label="Barber phone"
            value={newBarberPhone}
            onChange={(e) => setNewBarberPhone(e.target.value)}
            placeholder="Phone (optional)"
            className="form-control"
          />
          <Button type="submit" disabled={creatingBarber}>
            {creatingBarber ? 'Adding…' : 'Add Barber'}
          </Button>
        </form>
      </section>

      {loading ? (
        <EmptyState kind="loading" title="Loading barbers…" />
      ) : barbers.length === 0 ? (
        <EmptyState title="No barbers configured yet." />
      ) : (
        <>
          <div className="flex flex-wrap gap-2 pt-4 border-t border-white/10">
            {barbers.map((barber) => {
              const active = barber.id === selectedBarberId;
              return (
                <button
                  key={barber.id}
                  type="button"
                  onClick={() => setSelectedBarberId(barber.id)}
                  className={
                    active
                      ? 'px-4 py-2 rounded-xl text-xs font-bold bg-accent text-on-accent cursor-pointer'
                      : 'px-4 py-2 rounded-xl text-xs font-semibold bg-page border border-white/10 text-zinc-300 hover:border-accent/40 cursor-pointer'
                  }
                >
                  {barber.name}
                </button>
              );
            })}
          </div>

          {/* Weekly Schedule Editor */}
          <section className="space-y-4">
            <h3 className="text-base font-black uppercase tracking-tight text-white">
              Weekly Working Hours
            </h3>

            {scheduleConflicts ? (
              <Alert
                tone="warning"
                action={
                  <div className="flex gap-2">
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={savingSchedule}
                      onClick={() => void handleSaveSchedule(true)}
                    >
                      Save &amp; Cancel {scheduleConflicts.count} Conflict(s)
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setScheduleConflicts(null)}
                    >
                      Keep Editing
                    </Button>
                  </div>
                }
              >
                This schedule change conflicts with {scheduleConflicts.count} existing
                appointment(s).
              </Alert>
            ) : null}

            <div className="space-y-2">
              {dayRows.map((row, idx) => {
                const label = WEEKDAYS.find((w) => w.dayOfWeek === row.dayOfWeek)?.label ?? '';
                return (
                  <div
                    key={row.dayOfWeek}
                    className="p-3 rounded-xl bg-page border border-white/10 flex flex-wrap items-center justify-between gap-3"
                  >
                    <label className="inline-flex items-center gap-2.5 text-sm font-bold text-zinc-200 w-32 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={row.enabled}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          setDayRows((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, enabled } : item)),
                          );
                          setScheduleConflicts(null);
                        }}
                      />
                      {label}
                    </label>
                    {row.enabled ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="time"
                          aria-label={`${label} opens`}
                          value={row.opens}
                          onChange={(e) => {
                            const opens = e.target.value;
                            setDayRows((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, opens } : item)),
                            );
                            setScheduleConflicts(null);
                          }}
                          className="form-control py-1.5 text-xs"
                        />
                        <span className="text-zinc-500 text-xs">to</span>
                        <input
                          type="time"
                          aria-label={`${label} closes`}
                          value={row.closes}
                          onChange={(e) => {
                            const closes = e.target.value;
                            setDayRows((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, closes } : item)),
                            );
                            setScheduleConflicts(null);
                          }}
                          className="form-control py-1.5 text-xs"
                        />
                      </div>
                    ) : (
                      <span className="text-xs text-zinc-500">Day Off</span>
                    )}
                  </div>
                );
              })}
            </div>

            <Button onClick={() => void handleSaveSchedule(false)} disabled={savingSchedule}>
              {savingSchedule ? 'Saving…' : 'Save Weekly Schedule'}
            </Button>
          </section>

          {/* Time-Off Editor */}
          <section className="space-y-4 pt-6 border-t border-white/10">
            <h3 className="text-base font-black uppercase tracking-tight text-white">
              Scheduled Time-Off
            </h3>

            {timeOffConflicts ? (
              <Alert
                tone="warning"
                action={
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={savingTimeOff}
                    onClick={(e) => void handleAddTimeOff(e, true)}
                  >
                    Confirm ({timeOffConflicts.count} conflict(s))
                  </Button>
                }
              >
                This time-off range overlaps {timeOffConflicts.count} existing appointment(s).
              </Alert>
            ) : null}

            <form
              onSubmit={(e) => void handleAddTimeOff(e, false)}
              className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div>
                <label
                  htmlFor="to-start"
                  className="block text-xs font-bold uppercase text-zinc-400 mb-1"
                >
                  Start Date
                </label>
                <input
                  id="to-start"
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setTimeOffConflicts(null);
                  }}
                  className="form-control w-full"
                />
              </div>
              <div>
                <label
                  htmlFor="to-end"
                  className="block text-xs font-bold uppercase text-zinc-400 mb-1"
                >
                  End Date
                </label>
                <input
                  id="to-end"
                  type="date"
                  required
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setTimeOffConflicts(null);
                  }}
                  className="form-control w-full"
                />
              </div>
              <div>
                <label
                  htmlFor="to-reason"
                  className="block text-xs font-bold uppercase text-zinc-400 mb-1"
                >
                  Reason
                </label>
                <input
                  id="to-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Vacation / Training"
                  className="form-control w-full"
                />
              </div>
              <Button type="submit" disabled={savingTimeOff}>
                {savingTimeOff ? 'Adding…' : 'Add Time-Off'}
              </Button>
            </form>

            {timeOffList.length === 0 ? (
              <p className="text-xs text-zinc-500">No upcoming time-off entries.</p>
            ) : (
              <div className="space-y-2">
                {timeOffList.map((entry) => (
                  <div
                    key={entry.id}
                    className="p-3 rounded-xl bg-page border border-white/10 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-bold text-white">
                        {formatLocalDate(entry.startDate)} – {formatLocalDate(entry.endDate)}
                      </p>
                      {entry.reason ? (
                        <p className="text-xs text-zinc-400">{entry.reason}</p>
                      ) : null}
                    </div>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => void handleDeleteTimeOff(entry.id)}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
