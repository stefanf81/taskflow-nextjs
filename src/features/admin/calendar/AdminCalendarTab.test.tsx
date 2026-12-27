import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appointmentsApi, barbersApi, shopApi } from '@/lib/api/endpoints';
import { ShopClockProvider } from '@/lib/shop/shop-context';
import { FlashProvider } from '@/lib/ui/flash-context';
import { AdminEventsProvider } from '../admin-events-context';
import { AdminCalendarTab } from './AdminCalendarTab';

const MOCK_SHOP = {
  timeZone: 'America/New_York',
  maxAdvanceDays: 90,
  announcement: '',
  openingHours: [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
    dayOfWeek,
    opens: '09:00',
    closes: '17:00',
  })),
};

describe('AdminCalendarTab', () => {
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

  it('supports Week and Day views, barber columns, and booking detail actions', async () => {
    vi.spyOn(appointmentsApi, 'listCalendar').mockImplementation(async (from) => [
      {
        id: 7,
        customerName: 'Jordan Lee',
        customerEmail: 'jordan@example.com',
        customerPhone: '555-0177',
        barberName: 'Alex the Barber',
        bookingDate: from,
        bookingTime: '10:00',
        bookingEndTime: '10:30',
        serviceType: 'Classic Haircut',
        status: 'PENDING',
      },
    ]);

    render(
      <FlashProvider>
        <ShopClockProvider>
          <AdminEventsProvider eventSourceFactory={() => null}>
            <AdminCalendarTab />
          </AdminEventsProvider>
        </ShopClockProvider>
      </FlashProvider>,
    );

    await waitFor(() => expect(screen.getByText('Jordan Lee')).toBeInTheDocument());

    // Open booking detail panel
    fireEvent.click(screen.getByRole('button', { name: /Jordan Lee/i }));
    expect(
      screen.getByRole('region', { name: 'Selected appointment details' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/jordan@example.com/i)).toBeInTheDocument();

    // Switch to Day view -> barber columns appear
    fireEvent.click(screen.getByRole('tab', { name: 'Day' }));
    await waitFor(() =>
      expect(screen.getByRole('columnheader', { name: 'Alex the Barber' })).toBeInTheDocument(),
    );
    expect(screen.getByRole('columnheader', { name: 'Sara the Stylist' })).toBeInTheDocument();
  });
});
