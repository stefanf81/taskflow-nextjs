import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { barbersApi, shopApi } from '@/lib/api/endpoints';
import { ShopClockProvider } from '@/lib/shop/shop-context';
import { FlashProvider } from '@/lib/ui/flash-context';
import { AdminSchedulesTab } from './AdminSchedulesTab';

const MOCK_SHOP = {
  timeZone: 'America/New_York',
  maxAdvanceDays: 90,
  announcement: '',
  openingHours: [{ dayOfWeek: 1, opens: '09:00', closes: '17:00' }],
};

describe('AdminSchedulesTab', () => {
  beforeEach(() => {
    vi.spyOn(shopApi, 'getShopInfo').mockResolvedValue(MOCK_SHOP);
    vi.spyOn(barbersApi, 'listAdmin').mockResolvedValue([
      { id: 1, name: 'Alex the Barber', email: 'alex@shop.test', phone: '555-0101' },
      { id: 2, name: 'Sara the Stylist', email: 'sara@shop.test', phone: '555-0102' },
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('never submits expectedConflicts via ordinary Add Time-Off button; requires explicit confirmation', async () => {
    vi.spyOn(barbersApi, 'getSchedule').mockResolvedValue({
      revision: 'rev-1',
      days: [{ dayOfWeek: 1, opens: '09:00', closes: '17:00' }],
    });
    vi.spyOn(barbersApi, 'listTimeOff').mockResolvedValue([]);
    const previewSpy = vi.spyOn(barbersApi, 'previewTimeOff').mockResolvedValue({
      conflictCount: 2,
      conflictsRevision: 'conflict-token-abc',
    });
    const addSpy = vi.spyOn(barbersApi, 'addTimeOff').mockResolvedValue({
      id: 99,
      startDate: '2027-01-10',
      endDate: '2027-01-12',
      reason: 'Vacation',
    });

    render(
      <FlashProvider>
        <ShopClockProvider>
          <AdminSchedulesTab />
        </ShopClockProvider>
      </FlashProvider>,
    );

    await waitFor(() => expect(screen.getByLabelText('Start Date')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Start Date'), { target: { value: '2027-01-10' } });
    fireEvent.change(screen.getByLabelText('End Date'), { target: { value: '2027-01-12' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Vacation' } });

    // 1st click on Add Time-Off -> previews conflicts, does NOT call addTimeOff
    fireEvent.click(screen.getByRole('button', { name: 'Add Time-Off' }));
    await waitFor(() =>
      expect(screen.getByText(/overlaps 2 existing appointment/i)).toBeInTheDocument(),
    );
    expect(previewSpy).toHaveBeenCalledTimes(1);
    expect(addSpy).not.toHaveBeenCalled();

    // 2nd click on ordinary Add Time-Off MUST STILL NOT submit expectedConflicts (C2 regression)
    fireEvent.click(screen.getByRole('button', { name: 'Add Time-Off' }));
    await waitFor(() => expect(previewSpy).toHaveBeenCalledTimes(2));
    expect(addSpy).not.toHaveBeenCalled();

    // Clicking the explicit confirmation button DOES submit expectedConflicts
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Cancel 2 Appointment/i }));
    await waitFor(() => expect(addSpy).toHaveBeenCalledTimes(1));
    expect(addSpy).toHaveBeenCalledWith(1, {
      startDate: '2027-01-10',
      endDate: '2027-01-12',
      reason: 'Vacation',
      expectedConflicts: 'conflict-token-abc',
    });
  });

  it('clears previous barber schedule and shows an error when switching barbers fails', async () => {
    vi.spyOn(barbersApi, 'getSchedule')
      .mockResolvedValueOnce({
        revision: 'rev-1',
        days: [{ dayOfWeek: 1, opens: '09:00', closes: '17:00' }],
      })
      .mockRejectedValueOnce(new Error('Network failure'));
    vi.spyOn(barbersApi, 'listTimeOff')
      .mockResolvedValueOnce([
        { id: 1, startDate: '2027-02-01', endDate: '2027-02-02', reason: 'Alex PTO' },
      ])
      .mockRejectedValueOnce(new Error('Network failure'));

    render(
      <FlashProvider>
        <ShopClockProvider>
          <AdminSchedulesTab />
        </ShopClockProvider>
      </FlashProvider>,
    );

    await waitFor(() => expect(screen.getByText('Alex PTO')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Sara the Stylist' }));

    await waitFor(() =>
      expect(screen.getByText(/Could not load barber schedule/i)).toBeInTheDocument(),
    );
    // Alex's stale PTO must NOT remain visible while viewing Sara
    expect(screen.queryByText('Alex PTO')).not.toBeInTheDocument();
  });

  it('does not discard an in-flight schedule load when the active barber is clicked again', async () => {
    let resolveSchedule!: (value: Awaited<ReturnType<typeof barbersApi.getSchedule>>) => void;
    let resolveTimeOff!: (value: Awaited<ReturnType<typeof barbersApi.listTimeOff>>) => void;
    vi.spyOn(barbersApi, 'getSchedule').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSchedule = resolve;
        }),
    );
    vi.spyOn(barbersApi, 'listTimeOff').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveTimeOff = resolve;
        }),
    );

    render(
      <FlashProvider>
        <ShopClockProvider>
          <AdminSchedulesTab />
        </ShopClockProvider>
      </FlashProvider>,
    );

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Alex the Barber' })).toBeInTheDocument(),
    );
    await waitFor(() => expect(screen.getByText('Loading barber schedule…')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Alex the Barber' }));

    await act(async () => {
      resolveSchedule({
        revision: 'rev-1',
        days: [{ dayOfWeek: 1, opens: '09:00', closes: '17:00' }],
      });
      resolveTimeOff([]);
    });

    await waitFor(() => expect(screen.getByText('Weekly Working Hours')).toBeInTheDocument());
    expect(screen.queryByText('Loading barber schedule…')).not.toBeInTheDocument();
  });
});
