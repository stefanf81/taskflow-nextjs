import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appointmentsApi, shopApi } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/validation';
import { ShopClockProvider } from '@/lib/shop/shop-context';
import { ReschedulePicker } from './ReschedulePicker';

const MOCK_SHOP = {
  timeZone: 'America/New_York',
  maxAdvanceDays: 90,
  announcement: '',
  openingHours: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
    dayOfWeek,
    opens: '09:00',
    closes: '17:00',
  })),
};

describe('ReschedulePicker', () => {
  beforeEach(() => {
    vi.spyOn(shopApi, 'getShopInfo').mockResolvedValue(MOCK_SHOP);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hides slots and disables Confirm Reschedule when availability fails until Retry succeeds', async () => {
    const spy = vi
      .spyOn(appointmentsApi, 'getCustomerRescheduleAvailability')
      .mockRejectedValueOnce(new ApiError(503, { detail: 'Temporarily offline' }))
      .mockResolvedValueOnce(['09:00']);

    render(
      <ShopClockProvider>
        <ReschedulePicker
          publicId="TF-0001"
          currentDate="2027-01-05"
          currentTime="09:00"
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      </ShopClockProvider>,
    );

    await waitFor(() => expect(screen.getByText(/Temporarily offline/i)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: '10:00 AM' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm Reschedule' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '10:00 AM' })).toBeInTheDocument(),
    );
  });
});
