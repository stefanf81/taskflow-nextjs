import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appointmentsApi, shopApi } from '@/lib/api/endpoints';
import { AuthProvider } from '@/lib/auth/auth-context';
import { ShopClockProvider } from '@/lib/shop/shop-context';
import { FlashProvider } from '@/lib/ui/flash-context';
import { CustomerPortal } from './CustomerPortal';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

describe('CustomerPortal', () => {
  beforeEach(() => {
    vi.spyOn(shopApi, 'getShopInfo').mockResolvedValue({
      timeZone: 'America/New_York',
      maxAdvanceDays: 90,
      announcement: '',
      openingHours: [{ dayOfWeek: 1, opens: '09:00', closes: '17:00' }],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('only offers .ics calendar download for PENDING and APPROVED appointments (M4)', async () => {
    vi.spyOn(appointmentsApi, 'listCustomerAppointments').mockResolvedValue({
      content: [
        {
          id: 1,
          publicId: 'TF-0001',
          customerName: 'Alice',
          customerEmail: 'alice@example.com',
          customerPhone: '555-0101',
          barberName: 'Alex the Barber',
          bookingDate: '2027-02-10',
          bookingTime: '10:00',
          serviceType: 'Classic Haircut',
          status: 'APPROVED',
          createdAt: '2026-12-27T10:00:00Z',
          updatedAt: '2026-12-27T10:00:00Z',
        },
        {
          id: 2,
          publicId: 'TF-0002',
          customerName: 'Alice',
          customerEmail: 'alice@example.com',
          customerPhone: '555-0101',
          barberName: 'Alex the Barber',
          bookingDate: '2027-02-11',
          bookingTime: '11:00',
          serviceType: 'Modern Skin Fade',
          status: 'DENIED',
          createdAt: '2026-12-27T10:00:00Z',
          updatedAt: '2026-12-27T10:00:00Z',
        },
        {
          id: 3,
          publicId: 'TF-0003',
          customerName: 'Alice',
          customerEmail: 'alice@example.com',
          customerPhone: '555-0101',
          barberName: 'Alex the Barber',
          bookingDate: '2027-02-12',
          bookingTime: '12:00',
          serviceType: 'Beard Trim & Shave',
          status: 'CANCELLED',
          createdAt: '2026-12-27T10:00:00Z',
          updatedAt: '2026-12-27T10:00:00Z',
        },
      ],
      page: { number: 0, size: 10, totalElements: 3, totalPages: 1 },
    });

    render(
      <FlashProvider>
        <AuthProvider>
          <ShopClockProvider>
            <CustomerPortal />
          </ShopClockProvider>
        </AuthProvider>
      </FlashProvider>,
    );

    await waitFor(() => expect(screen.getByText('TF-0003')).toBeInTheDocument());
    expect(screen.getAllByRole('button', { name: /\.ics/i })).toHaveLength(1);
  });
});
