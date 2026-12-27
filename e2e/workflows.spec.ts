import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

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

test.describe('Authenticated Customer & Admin Workflows', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/appointments/public/shop', (route) =>
      route.fulfill({ json: MOCK_SHOP }),
    );
    await page.route('**/api/v1/auth/csrf', (route) => route.fulfill({ status: 204 }));
  });

  test('customer portal hides .ics on cancelled bookings and passes WCAG 2.1 AA', async ({
    page,
  }) => {
    await page
      .context()
      .addCookies([{ name: 'taskflow_session', value: '1', url: 'http://127.0.0.1:3000' }]);
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        json: { username: 'alice@example.com', role: 'ROLE_CUSTOMER', emailVerified: true },
      }),
    );
    await page.route('**/api/v1/customer/appointments**', (route) =>
      route.fulfill({
        json: {
          content: [
            {
              id: 1,
              publicId: 'TF-1001',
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
              publicId: 'TF-1002',
              customerName: 'Alice',
              customerEmail: 'alice@example.com',
              customerPhone: '555-0101',
              barberName: 'Alex the Barber',
              bookingDate: '2027-02-11',
              bookingTime: '11:00',
              serviceType: 'Modern Skin Fade',
              status: 'CANCELLED',
              createdAt: '2026-12-27T10:00:00Z',
              updatedAt: '2026-12-27T10:00:00Z',
            },
          ],
          page: { number: 0, size: 10, totalElements: 2, totalPages: 1 },
        },
      }),
    );

    const res = await page.goto('/customer');
    expect(res?.headers()['cache-control']).toContain('no-store');
    await expect(page.getByRole('heading', { name: 'My Appointments' })).toBeVisible();
    await expect(page.getByText('TF-1001')).toBeVisible();
    await expect(page.getByText('TF-1002')).toBeVisible();
    await expect(page.getByRole('button', { name: /\.ics/i })).toHaveCount(1);

    const accessibility = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });

  test('owner dashboard supports appointments filters, calendar day/week views, and WCAG 2.1 AA', async ({
    page,
  }) => {
    await page
      .context()
      .addCookies([{ name: 'taskflow_session', value: '1', url: 'http://127.0.0.1:3000' }]);
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        json: { username: 'admin', role: 'ROLE_ADMIN', emailVerified: true },
      }),
    );
    await page.route('**/api/v1/appointments/events', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: 'event: ready\ndata: ok\n\n',
      }),
    );
    await page.route('**/api/v1/appointments?*', (route) =>
      route.fulfill({
        json: {
          stats: {
            pending: 1,
            approved: 1,
            denied: 0,
            overdue: 0,
            total: 2,
            approvedRevenue: 35,
            progress: 50,
          },
          page: {
            content: [
              {
                id: 10,
                publicId: 'TF-2001',
                customerName: 'Jordan Lee',
                customerEmail: 'jordan@example.com',
                customerPhone: '555-0201',
                barberName: 'Alex the Barber',
                bookingDate: '2027-02-15',
                bookingTime: '10:00',
                serviceType: 'Classic Haircut',
                status: 'PENDING',
                createdAt: '2026-12-27T10:00:00Z',
                updatedAt: '2026-12-27T10:00:00Z',
              },
            ],
            page: { number: 0, size: 10, totalElements: 1, totalPages: 1 },
          },
        },
      }),
    );
    await page.route('**/api/v1/barbers/admin', (route) =>
      route.fulfill({
        json: [
          {
            id: 1,
            name: 'Alex the Barber',
            email: 'alex@shop.test',
            phone: '555-0101',
            active: true,
          },
          {
            id: 2,
            name: 'Sara the Stylist',
            email: 'sara@shop.test',
            phone: '555-0102',
            active: true,
          },
        ],
      }),
    );
    await page.route('**/api/v1/appointments/calendar?*', (route) =>
      route.fulfill({
        json: [],
      }),
    );

    const res = await page.goto('/admin/appointments');
    expect(res?.headers()['cache-control']).toContain('no-store');
    await expect(page.getByRole('heading', { name: 'TaskFlow Owner Panel' })).toBeVisible();
    await expect(page.getByText('Jordan Lee')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Overdue/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Cancelled/i })).toBeVisible();

    const accessibility = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(accessibility.violations).toEqual([]);

    // Navigate to Calendar and switch to Day view
    await page.getByRole('link', { name: 'Calendar' }).click();
    await expect(page.getByRole('tab', { name: 'Day' })).toBeVisible();
    await page.getByRole('tab', { name: 'Day' }).click();
    await expect(page.getByRole('columnheader', { name: 'Alex the Barber' })).toBeVisible();
  });

  test('landing page remains usable and accessible on a mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/v1/catalog', (route) =>
      route.fulfill({
        json: [
          {
            id: 1,
            name: 'Classic Haircut',
            category: 'hair',
            price: 35,
            durationMinutes: 30,
            description: 'Precision scissor cut.',
            version: 0,
          },
        ],
      }),
    );
    await page.route('**/api/v1/catalog/products', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/v1/barbers', (route) =>
      route.fulfill({ json: [{ id: 1, name: 'Alex the Barber' }] }),
    );
    await page.route('**/api/v1/reviews/public/barber-ratings', (route) =>
      route.fulfill({ json: [] }),
    );
    await page.route('**/api/v1/appointments/public/busy-slots**', (route) =>
      route.fulfill({ json: [] }),
    );

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Luxury Barber');

    const accessibility = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });

  test('owner schedules prevents accidental conflict cancellation and keeps session on failed logout', async ({
    page,
  }) => {
    await page
      .context()
      .addCookies([{ name: 'taskflow_session', value: '1', url: 'http://127.0.0.1:3000' }]);
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        json: { username: 'admin', role: 'ROLE_ADMIN', emailVerified: true },
      }),
    );
    await page.route('**/api/v1/appointments/events', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: 'event: ready\ndata: ok\n\n',
      }),
    );
    await page.route('**/api/v1/barbers/admin', (route) =>
      route.fulfill({
        json: [{ id: 1, name: 'Alex the Barber', email: 'alex@shop.test', phone: '555-0101' }],
      }),
    );
    await page.route('**/api/v1/barbers/1/schedule', (route) =>
      route.fulfill({
        json: { revision: 'rev-1', days: [{ dayOfWeek: 1, opens: '09:00', closes: '17:00' }] },
      }),
    );

    let timeOffCreatedWithToken: string | undefined;
    await page.route('**/api/v1/barbers/1/time-off/preview', (route) =>
      route.fulfill({
        json: { conflictCount: 2, conflictsRevision: 'tok-conflict-2' },
      }),
    );
    await page.route('**/api/v1/barbers/1/time-off', async (route) => {
      if (route.request().method() === 'GET') {
        return route.fulfill({ json: [] });
      }
      const body = route.request().postDataJSON() as { expectedConflicts?: string };
      timeOffCreatedWithToken = body.expectedConflicts;
      return route.fulfill({
        status: 201,
        json: { id: 5, startDate: '2027-03-10', endDate: '2027-03-12', reason: 'Trip' },
      });
    });
    await page.route('**/api/v1/auth/logout', (route) =>
      route.fulfill({ status: 503, json: { detail: 'Logout backend temporarily unavailable' } }),
    );

    await page.goto('/admin/schedules');
    await expect(page.getByLabel('Start Date')).toBeVisible();

    await page.getByLabel('Start Date').fill('2027-03-10');
    await page.getByLabel('End Date').fill('2027-03-12');
    await page.getByLabel('Reason').fill('Trip');

    // Ordinary submit previews conflicts; pressing it a second time MUST NOT cancel appointments
    await page.getByRole('button', { name: 'Add Time-Off' }).click();
    await expect(page.getByText(/overlaps 2 existing appointment/i)).toBeVisible();
    await page.getByRole('button', { name: 'Add Time-Off' }).click();
    expect(timeOffCreatedWithToken).toBeUndefined();

    // Explicit confirm submits the conflict token
    await page.getByRole('button', { name: /Confirm & Cancel 2 Appointment/i }).click();
    await expect(page.getByText(/2 conflicting appointments cancelled/i)).toBeVisible();
    expect(timeOffCreatedWithToken).toBe('tok-conflict-2');

    // Failed logout keeps user on /admin/schedules with error alert
    await page.getByRole('button', { name: 'Log Out' }).click();
    await expect(page.getByText(/Logout backend temporarily unavailable/i)).toBeVisible();
    expect(page.url()).toContain('/admin/schedules');
  });
});
