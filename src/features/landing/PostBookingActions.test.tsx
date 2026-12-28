import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appointmentsApi, reviewsApi, shopApi } from '@/lib/api/endpoints';
import { ShopClockProvider } from '@/lib/shop/shop-context';
import { PostBookingActions } from './PostBookingActions';

describe('PostBookingActions', () => {
  beforeEach(() => {
    vi.spyOn(shopApi, 'getShopInfo').mockResolvedValue({
      timeZone: 'America/New_York',
      maxAdvanceDays: 90,
      announcement: '',
      openingHours: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
        dayOfWeek,
        opens: '09:00',
        closes: '17:00',
      })),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('supports guest reschedule, cancel, and review submission flows', async () => {
    vi.spyOn(appointmentsApi, 'getPublicRescheduleAvailability').mockResolvedValue([]);
    const reschedSpy = vi.spyOn(appointmentsApi, 'publicReschedule').mockResolvedValue({
      id: 1,
      publicId: 'TF-0042',
      customerName: 'Alex',
      customerEmail: 'alex@example.com',
      customerPhone: '555-0100',
      barberName: 'Alex the Barber',
      bookingDate: '2027-01-12',
      bookingTime: '11:00',
      serviceType: 'Classic Haircut',
      status: 'PENDING',
      createdAt: '2026-12-27T10:00:00Z',
      updatedAt: '2026-12-27T10:00:00Z',
    });
    const cancelSpy = vi.spyOn(appointmentsApi, 'publicCancel').mockResolvedValue(undefined);
    const reviewSpy = vi.spyOn(reviewsApi, 'submitReview').mockResolvedValue(undefined);

    render(
      <ShopClockProvider>
        <PostBookingActions />
      </ShopClockProvider>,
    );

    // Reschedule flow
    fireEvent.change(screen.getByLabelText('Booking Reference'), { target: { value: 'tf-0042' } });
    fireEvent.change(screen.getByLabelText('Booking Email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Check Availability/i }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '11:00 AM' })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '11:00 AM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Reschedule' }));
    await waitFor(() => expect(reschedSpy).toHaveBeenCalledTimes(1));
    expect(screen.getByText(/Booking TF-0042 moved to/i)).toBeInTheDocument();

    // Cancel flow
    fireEvent.click(screen.getByRole('tab', { name: 'Cancel' }));
    fireEvent.change(screen.getByLabelText('Booking Reference'), { target: { value: 'TF-0042' } });
    fireEvent.change(screen.getByLabelText('Booking Email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Cancel Booking/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Confirm Cancellation/i }));
    await waitFor(() => expect(cancelSpy).toHaveBeenCalledWith('tf-0042', 'alex@example.com'));

    // Review flow
    fireEvent.click(screen.getByRole('tab', { name: 'Leave Review' }));
    fireEvent.change(screen.getByLabelText('Booking Reference'), { target: { value: 'TF-0042' } });
    fireEvent.change(screen.getByLabelText('Booking Email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Review/i }));
    await waitFor(() =>
      expect(reviewSpy).toHaveBeenCalledWith('tf-0042', {
        customerEmail: 'alex@example.com',
        rating: 5,
      }),
    );
  });
});
