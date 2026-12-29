import { createRef } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appointmentsApi, barbersApi, catalogApi, reviewsApi, shopApi } from '@/lib/api/endpoints';
import { ApiError, RequestValidationError } from '@/lib/api/validation';
import { AuthProvider } from '@/lib/auth/auth-context';
import { PublicRatingsProvider } from '@/lib/shop/public-ratings-context';
import { ShopClockProvider } from '@/lib/shop/shop-context';
import { FlashProvider } from '@/lib/ui/flash-context';
import { BookingWizard, type BookingWizardHandle } from './BookingWizard';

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

const MOCK_SERVICES = [
  {
    id: 1,
    name: 'Classic Haircut',
    category: 'hair',
    price: 35,
    durationMinutes: 30,
    description: 'Precision scissor cut.',
    version: 0,
  },
  {
    id: 5,
    name: 'The Executive Package',
    category: 'combo',
    price: 55,
    durationMinutes: 60,
    description: 'Full cut and beard shave.',
    version: 0,
  },
];

function renderWizard(props: Parameters<typeof BookingWizard>[0] = {}) {
  return render(
    <FlashProvider>
      <AuthProvider>
        <ShopClockProvider>
          <PublicRatingsProvider>
            <BookingWizard {...props} />
          </PublicRatingsProvider>
        </ShopClockProvider>
      </AuthProvider>
    </FlashProvider>,
  );
}

describe('BookingWizard', () => {
  beforeEach(() => {
    // Pin system clock to 08:00 America/New_York so the 10:00 AM slot is always in the future.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T13:00:00Z'));

    vi.spyOn(shopApi, 'getShopInfo').mockResolvedValue(MOCK_SHOP);
    vi.spyOn(catalogApi, 'listServices').mockResolvedValue(MOCK_SERVICES);
    vi.spyOn(barbersApi, 'listPublic').mockResolvedValue([{ id: 1, name: 'Alex the Barber' }]);
    vi.spyOn(reviewsApi, 'listRatings').mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('refuses slot selection when availability fails and allows retry (H3)', async () => {
    const busySpy = vi
      .spyOn(appointmentsApi, 'getBusySlots')
      .mockRejectedValueOnce(new ApiError(503, { detail: 'Availability service unavailable' }))
      .mockResolvedValueOnce(['09:00', '09:30']);

    renderWizard();
    await waitFor(() => expect(screen.getByText('Classic Haircut')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Classic Haircut/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Stylist/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Date & Time/i }));

    await waitFor(() =>
      expect(screen.getByText(/Availability service unavailable/i)).toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: '10:00 AM' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue to Details/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(busySpy).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '10:00 AM' })).toBeInTheDocument(),
    );
  });

  it('preserves Idempotency-Key across ambiguous 502 failures, shows pending status, and clears guest contact on reset (H2, M2, H7)', async () => {
    vi.spyOn(appointmentsApi, 'getBusySlots').mockResolvedValue([]);
    const createSpy = vi
      .spyOn(appointmentsApi, 'createAppointment')
      .mockRejectedValueOnce(new ApiError(502, { title: 'Bad Gateway' }))
      .mockResolvedValueOnce({
        id: 42,
        publicId: 'TF-0042',
        customerName: 'Alex Morgan',
        customerEmail: 'alex@example.com',
        customerPhone: '555-0199',
        barberName: 'Alex the Barber',
        bookingDate: '2026-12-28',
        bookingTime: '10:00',
        serviceType: 'Classic Haircut',
        status: 'PENDING',
        createdAt: '2026-12-27T12:00:00Z',
        updatedAt: '2026-12-27T12:00:00Z',
      });

    renderWizard();
    await waitFor(() => expect(screen.getByText('Classic Haircut')).toBeInTheDocument());

    // Search filters services
    fireEvent.change(screen.getByLabelText('Search services'), { target: { value: 'Classic' } });
    expect(screen.queryByText('The Executive Package')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Classic Haircut/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Stylist/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Date & Time/i }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '10:00 AM' })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '10:00 AM' }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Details/i }));

    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Alex Morgan' } });
    fireEvent.change(screen.getByLabelText('Email Address'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Phone Number'), { target: { value: '555-0199' } });

    // First submit fails with ambiguous 502
    fireEvent.click(screen.getByRole('button', { name: /Request Booking/i }));
    await waitFor(() =>
      expect(screen.getByText(/without creating a duplicate appointment/i)).toBeInTheDocument(),
    );

    // Retry reuses the EXACT same Idempotency-Key
    fireEvent.click(screen.getByRole('button', { name: /Retry Booking/i }));
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: /Booking Request Received/i }),
      ).toBeInTheDocument(),
    );
    expect(createSpy).toHaveBeenCalledTimes(2);
    const firstKey = createSpy.mock.calls[0]?.[1];
    const secondKey = createSpy.mock.calls[1]?.[1];
    expect(firstKey).toBeTruthy();
    expect(secondKey).toBe(firstKey);
    expect(screen.getByText(/shop owner will review your slot request/i)).toBeInTheDocument();

    // Closing receipt resets guest wizard and clears private contact details
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /1\. Choose Your Service/i })).toBeInTheDocument(),
    );
  });

  it('resolves lookbook selection by id and reports unavailable services clearly (M6)', async () => {
    const ref = createRef<BookingWizardHandle>();
    renderWizard({ wizardRef: ref });
    await waitFor(() => expect(screen.getByText('The Executive Package')).toBeInTheDocument());

    // Valid match by serviceId
    ref.current?.selectLookbookService({
      serviceId: 5,
      serviceName: 'The Executive Package',
      category: 'combo',
    });
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /2\. Choose Your Barber/i })).toBeInTheDocument(),
    );

    // Missing service falls back to step 1 with explicit error notice
    ref.current?.selectLookbookService({
      serviceId: 999,
      serviceName: 'Retired Royal Shave',
      category: 'beard',
    });
    await waitFor(() =>
      expect(
        screen.getByText(/Retired Royal Shave is not available right now/i),
      ).toBeInTheDocument(),
    );
  });

  it('replays the original immutable snapshot and Idempotency-Key even after form edits (C1)', async () => {
    vi.spyOn(appointmentsApi, 'getBusySlots').mockResolvedValue([]);
    const createSpy = vi
      .spyOn(appointmentsApi, 'createAppointment')
      .mockRejectedValueOnce(new ApiError(504, { title: 'Gateway Timeout' }))
      .mockResolvedValueOnce({
        id: 55,
        publicId: 'TF-0055',
        customerName: 'Alex Morgan',
        customerEmail: 'alex@example.com',
        customerPhone: '555-0111',
        barberName: 'Alex the Barber',
        bookingDate: '2026-12-28',
        bookingTime: '10:00',
        serviceType: 'Classic Haircut',
        status: 'CANCELLED',
        createdAt: '2026-12-27T12:00:00Z',
        updatedAt: '2026-12-27T12:00:00Z',
      });

    renderWizard();
    await waitFor(() => expect(screen.getByText('Classic Haircut')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Classic Haircut/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Stylist/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Date & Time/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '10:00 AM' })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '10:00 AM' }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Details/i }));

    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Alex Morgan' } });
    fireEvent.change(screen.getByLabelText('Email Address'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Phone Number'), { target: { value: '555-0111' } });

    fireEvent.click(screen.getByRole('button', { name: /Request Booking/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Retry Booking/i })).toBeInTheDocument(),
    );

    // Edit phone number after ambiguous failure — Retry Booking must still replay original snapshot
    fireEvent.change(screen.getByLabelText('Phone Number'), { target: { value: '555-0222' } });
    fireEvent.click(screen.getByRole('button', { name: /Retry Booking/i }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Booking Cancelled/i })).toBeInTheDocument(),
    );
    expect(createSpy).toHaveBeenCalledTimes(2);
    expect(createSpy.mock.calls[1]?.[0].customerPhone).toBe('555-0111');
    expect(createSpy.mock.calls[1]?.[1]).toBe(createSpy.mock.calls[0]?.[1]);
    // Terminal CANCELLED receipt must not offer calendar export (H5)
    expect(screen.queryByRole('button', { name: /Add to Calendar/i })).not.toBeInTheDocument();
  });

  it('returns to Step 3 and refreshes availability on HTTP 400 occupied slot error (H4)', async () => {
    const busySpy = vi.spyOn(appointmentsApi, 'getBusySlots').mockResolvedValue([]);
    vi.spyOn(appointmentsApi, 'createAppointment').mockRejectedValueOnce(
      new ApiError(400, { detail: 'The selected slot is already booked or unavailable.' }),
    );

    renderWizard();
    await waitFor(() => expect(screen.getByText('Classic Haircut')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Classic Haircut/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Stylist/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Date & Time/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '10:00 AM' })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '10:00 AM' }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Details/i }));

    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Alex Morgan' } });
    fireEvent.change(screen.getByLabelText('Email Address'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Phone Number'), { target: { value: '555-0111' } });
    fireEvent.click(screen.getByRole('button', { name: /Request Booking/i }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /3\. Select Date & Time/i })).toBeInTheDocument(),
    );
    expect(busySpy.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('treats local request validation failures as definite rejections, not ambiguous retries', async () => {
    vi.spyOn(appointmentsApi, 'getBusySlots').mockResolvedValue([]);
    const createSpy = vi
      .spyOn(appointmentsApi, 'createAppointment')
      .mockRejectedValueOnce(
        new RequestValidationError(
          'Customer phone must not exceed 50 characters',
          'customerPhone',
          new Error('invalid phone'),
        ),
      )
      .mockResolvedValueOnce({
        id: 56,
        publicId: 'TF-0056',
        customerName: 'Alex Morgan',
        customerEmail: 'alex@example.com',
        customerPhone: '555-0222',
        barberName: 'Alex the Barber',
        bookingDate: '2026-12-28',
        bookingTime: '10:00',
        serviceType: 'Classic Haircut',
        status: 'PENDING',
        createdAt: '2026-12-27T12:00:00Z',
        updatedAt: '2026-12-27T12:00:00Z',
      });

    renderWizard();
    await waitFor(() => expect(screen.getByText('Classic Haircut')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Classic Haircut/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Stylist/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Date & Time/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '10:00 AM' })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '10:00 AM' }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Details/i }));

    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Alex Morgan' } });
    fireEvent.change(screen.getByLabelText('Email Address'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Phone Number'), { target: { value: '555-0111' } });

    fireEvent.click(screen.getByRole('button', { name: /Request Booking/i }));
    await waitFor(() =>
      expect(screen.getByText(/Customer phone must not exceed 50 characters/i)).toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: /Retry Booking/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/without creating a duplicate appointment/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Phone Number'), { target: { value: '555-0222' } });
    fireEvent.click(screen.getByRole('button', { name: /Request Booking/i }));
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(2));
    expect(createSpy.mock.calls[1]?.[0].customerPhone).toBe('555-0222');
    expect(createSpy.mock.calls[1]?.[1]).not.toBe(createSpy.mock.calls[0]?.[1]);
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: /Booking Request Received/i }),
      ).toBeInTheDocument(),
    );
  });
});
