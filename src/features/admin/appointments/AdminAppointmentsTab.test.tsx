import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appointmentsApi, shopApi } from '@/lib/api/endpoints';
import { ShopClockProvider } from '@/lib/shop/shop-context';
import { FlashProvider } from '@/lib/ui/flash-context';
import { AdminEventsProvider } from '../admin-events-context';
import { AdminAppointmentsTab } from './AdminAppointmentsTab';

const MOCK_SHOP = {
  timeZone: 'America/New_York',
  maxAdvanceDays: 90,
  announcement: '',
  openingHours: [{ dayOfWeek: 1, opens: '09:00', closes: '17:00' }],
};

const DASHBOARD_RESPONSE = {
  stats: {
    pending: 2,
    approved: 1,
    denied: 0,
    overdue: 1,
    total: 4,
    approvedRevenue: 35,
    progress: 25,
  },
  page: {
    content: [
      {
        id: 1,
        publicId: 'TF-0001',
        customerName: 'Pending Alice',
        customerEmail: 'alice@example.com',
        customerPhone: '555-0101',
        barberName: 'Alex the Barber',
        bookingDate: '2027-02-10',
        bookingTime: '10:00',
        serviceType: 'Classic Haircut',
        status: 'PENDING',
        createdAt: '2026-12-27T10:00:00Z',
        updatedAt: '2026-12-27T10:00:00Z',
      },
      {
        id: 2,
        publicId: 'TF-0002',
        customerName: 'Cancelled Bob',
        customerEmail: 'bob@example.com',
        customerPhone: '555-0102',
        barberName: 'Alex the Barber',
        bookingDate: '2027-02-10',
        bookingTime: '11:00',
        serviceType: 'Classic Haircut',
        status: 'CANCELLED',
        createdAt: '2026-12-27T10:00:00Z',
        updatedAt: '2026-12-27T10:00:00Z',
      },
    ],
    page: { number: 0, size: 10, totalElements: 2, totalPages: 1 },
  },
};

describe('AdminAppointmentsTab', () => {
  beforeEach(() => {
    vi.spyOn(shopApi, 'getShopInfo').mockResolvedValue(MOCK_SHOP);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hides Approve/Deny on CANCELLED bookings, supports Overdue/Cancelled filters, and bulk approves pending bookings', async () => {
    const listSpy = vi
      .spyOn(appointmentsApi, 'listDashboard')
      .mockResolvedValue(DASHBOARD_RESPONSE);
    const updateSpy = vi
      .spyOn(appointmentsApi, 'updateStatus')
      .mockResolvedValue({ ...DASHBOARD_RESPONSE.page.content[0]!, status: 'APPROVED' });

    render(
      <FlashProvider>
        <ShopClockProvider>
          <AdminEventsProvider eventSourceFactory={() => null}>
            <AdminAppointmentsTab />
          </AdminEventsProvider>
        </ShopClockProvider>
      </FlashProvider>,
    );

    await waitFor(() => expect(screen.getByText('Cancelled Bob')).toBeInTheDocument());

    // Only Pending Alice has Approve and Deny buttons; Cancelled Bob has neither (M3)
    expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Deny' })).toHaveLength(1);

    // Bulk select & approve pending appointments
    fireEvent.click(screen.getByLabelText('Select appointment TF-0001'));
    fireEvent.click(screen.getByRole('button', { name: /Approve Selected \(1\)/i }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith(1, 'APPROVED'));

    // Overdue & Cancelled filters pass through to listDashboard
    fireEvent.click(screen.getByRole('tab', { name: /Overdue/i }));
    await waitFor(() =>
      expect(listSpy).toHaveBeenCalledWith('overdue', '', 0, 10, expect.any(AbortSignal)),
    );

    fireEvent.click(screen.getByRole('tab', { name: /Cancelled/i }));
    await waitFor(() =>
      expect(listSpy).toHaveBeenCalledWith('cancelled', '', 0, 10, expect.any(AbortSignal)),
    );
  });
});
