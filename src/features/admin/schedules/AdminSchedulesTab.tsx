'use client';

import { useState, type FormEvent } from 'react';
import { barbersApi } from '@/lib/api/endpoints';
import { extractApiError } from '@/lib/api/validation';
import { useShopClock } from '@/lib/shop/shop-context';
import { formatLocalDate } from '@/lib/time-utils';
import { useFlash } from '@/lib/ui/flash-context';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { useScheduleEditor, WEEKDAYS } from './useScheduleEditor';

export function AdminSchedulesTab() {
  const { reloadShopInfo } = useShopClock();
  const { setErrorMessage, setSuccessMessage } = useFlash();

  const editor = useScheduleEditor({
    reloadShopInfo,
    setErrorMessage,
    setSuccessMessage,
  });

  // Add barber form
  const [newBarberName, setNewBarberName] = useState('');
  const [newBarberEmail, setNewBarberEmail] = useState('');
  const [newBarberPhone, setNewBarberPhone] = useState('');
  const [creatingBarber, setCreatingBarber] = useState(false);

  // Time-off form
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');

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
      await editor.loadBarbers();
      editor.selectBarber(created.id);
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not add barber.'));
    } finally {
      setCreatingBarber(false);
    }
  }

  async function handleSubmitTimeOff(event: FormEvent) {
    event.preventDefault();
    const saved = await editor.previewAndAddTimeOff(startDate, endDate, reason);
    if (saved) {
      setStartDate('');
      setEndDate('');
      setReason('');
    }
  }

  async function handleConfirmTimeOff() {
    const saved = await editor.confirmAddTimeOff(startDate, endDate, reason);
    if (saved) {
      setStartDate('');
      setEndDate('');
      setReason('');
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

      {editor.rosterLoading ? (
        <EmptyState kind="loading" title="Loading barbers…" />
      ) : editor.barbers.length === 0 ? (
        <EmptyState title="No barbers configured yet." />
      ) : (
        <>
          <div className="flex flex-wrap gap-2 pt-4 border-t border-white/10">
            {editor.barbers.map((barber) => {
              const active = barber.id === editor.selectedBarberId;
              return (
                <button
                  key={barber.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => editor.selectBarber(barber.id)}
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

          {editor.detailsStatus === 'loading' ? (
            <EmptyState kind="loading" title="Loading barber schedule…" />
          ) : editor.detailsStatus === 'error' ? (
            <EmptyState
              kind="error"
              title={editor.detailsError ?? 'Could not load barber schedule.'}
            >
              {editor.selectedBarberId !== null ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void editor.loadBarberDetails(editor.selectedBarberId!)}
                >
                  Retry
                </Button>
              ) : null}
            </EmptyState>
          ) : (
            <>
              {/* Weekly Schedule Editor */}
              <section className="space-y-4">
                <h3 className="text-base font-black uppercase tracking-tight text-white">
                  Weekly Working Hours
                </h3>

                {editor.revisionConflict ? (
                  <Alert
                    tone="warning"
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void editor.reloadAfterConflict()}
                      >
                        Reload Latest Schedule
                      </Button>
                    }
                  >
                    This schedule was modified in another session. Reload the latest version before
                    saving your changes.
                  </Alert>
                ) : null}

                {editor.scheduleConflicts ? (
                  <Alert
                    tone="warning"
                    action={
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={editor.savingSchedule}
                          onClick={() => void editor.confirmSaveSchedule()}
                        >
                          Save &amp; Cancel {editor.scheduleConflicts.count} Appointment(s)
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => editor.setScheduleConflicts(null)}
                        >
                          Keep Editing
                        </Button>
                      </div>
                    }
                  >
                    This schedule change conflicts with {editor.scheduleConflicts.count} existing
                    appointment(s). Confirming will cancel those bookings and notify the affected
                    customers.
                  </Alert>
                ) : null}

                <div className="space-y-2">
                  {editor.dayRows.map((row, idx) => {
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
                            onChange={(e) =>
                              editor.updateDayRow(idx, { enabled: e.target.checked })
                            }
                          />
                          {label}
                        </label>
                        {row.enabled ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="time"
                              aria-label={`${label} opening time`}
                              value={row.opens}
                              onChange={(e) => editor.updateDayRow(idx, { opens: e.target.value })}
                              className="form-control text-xs py-1.5"
                            />
                            <span className="text-xs text-zinc-500">to</span>
                            <input
                              type="time"
                              aria-label={`${label} closing time`}
                              value={row.closes}
                              onChange={(e) => editor.updateDayRow(idx, { closes: e.target.value })}
                              className="form-control text-xs py-1.5"
                            />
                          </div>
                        ) : (
                          <span className="text-xs text-zinc-500">Day off</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <Button
                  onClick={() => void editor.previewAndSaveSchedule()}
                  disabled={editor.savingSchedule}
                >
                  {editor.savingSchedule ? 'Saving…' : 'Save Schedule'}
                </Button>
              </section>

              {/* Time-Off Editor */}
              <section className="space-y-4 pt-6 border-t border-white/10">
                <h3 className="text-base font-black uppercase tracking-tight text-white">
                  Scheduled Time-Off
                </h3>

                {editor.timeOffConflicts ? (
                  <Alert
                    tone="warning"
                    action={
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={editor.savingTimeOff}
                          onClick={() => void handleConfirmTimeOff()}
                        >
                          Confirm &amp; Cancel {editor.timeOffConflicts.count} Appointment(s)
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => editor.setTimeOffConflicts(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    }
                  >
                    This time-off range overlaps {editor.timeOffConflicts.count} existing
                    appointment(s). Confirming will permanently cancel those appointments and notify
                    the affected customers.
                  </Alert>
                ) : null}

                <form
                  onSubmit={handleSubmitTimeOff}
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
                        editor.setTimeOffConflicts(null);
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
                        editor.setTimeOffConflicts(null);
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
                      onChange={(e) => {
                        setReason(e.target.value);
                        editor.setTimeOffConflicts(null);
                      }}
                      placeholder="Vacation, conference…"
                      className="form-control w-full"
                    />
                  </div>
                  <Button type="submit" disabled={editor.savingTimeOff}>
                    {editor.savingTimeOff ? 'Saving…' : 'Add Time-Off'}
                  </Button>
                </form>

                {editor.timeOffList.length === 0 ? (
                  <p className="text-xs text-zinc-500">No scheduled time-off for this barber.</p>
                ) : (
                  <div className="space-y-2">
                    {editor.timeOffList.map((entry) => (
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
                          onClick={() => void editor.deleteTimeOff(entry.id)}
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
        </>
      )}
    </div>
  );
}
