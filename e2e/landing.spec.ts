import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const MOCK_SHOP = {
  timeZone: 'America/New_York',
  maxAdvanceDays: 90,
  announcement: 'Welcome to TaskFlow Next.js',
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
    description: 'Precision scissor cut and hot towel finish.',
    version: 0,
  },
  {
    id: 2,
    name: 'Modern Skin Fade',
    category: 'hair',
    price: 40,
    durationMinutes: 45,
    description: 'Seamless zero-guard fade with crisp line-up.',
    version: 0,
  },
  {
    id: 5,
    name: 'The Executive Package',
    category: 'combo',
    price: 55,
    durationMinutes: 60,
    description: 'Classic Haircut, full Beard Shave, facial wash, and head massage.',
    version: 0,
  },
];

const MOCK_BARBERS = [
  { id: 1, name: 'Alex the Barber' },
  { id: 2, name: 'Sara the Stylist' },
];

test.describe('TaskFlow Next.js Landing, Security & Accessibility', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/appointments/public/shop', (route) =>
      route.fulfill({ json: MOCK_SHOP }),
    );
    await page.route('**/api/v1/catalog', (route) => route.fulfill({ json: MOCK_SERVICES }));
    await page.route('**/api/v1/catalog/products', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/v1/barbers', (route) => route.fulfill({ json: MOCK_BARBERS }));
    await page.route('**/api/v1/reviews/public/barber-ratings', (route) =>
      route.fulfill({ json: [] }),
    );
    await page.route('**/api/v1/appointments/public/busy-slots**', (route) =>
      route.fulfill({ json: [] }),
    );
  });

  test('renders landing page with strict nonce CSP, zero CSP violations, and WCAG 2.1 AA compliance', async ({
    page,
  }) => {
    const violations: string[] = [];
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => {
        (window as unknown as { __cspViolations?: string[] }).__cspViolations ??= [];
        (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
          `${e.violatedDirective}: ${e.blockedURI}`,
        );
      });
    });

    let ratingsRequests = 0;
    await page.route('**/api/v1/reviews/public/barber-ratings', (route) => {
      ratingsRequests += 1;
      return route.fulfill({ json: [] });
    });

    const response = await page.goto('/');
    expect(response?.status()).toBe(200);

    const headers = response?.headers() ?? {};
    expect(headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['content-security-policy']).toContain("'nonce-");
    expect(headers['content-security-policy']).not.toContain("'unsafe-inline'");

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Luxury Barber');
    await expect(page.getByText('Welcome to TaskFlow Next.js')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Classic Haircut' })).toBeVisible();

    // Shared ratings provider prevents duplicate ratings requests across BookingWizard + ShopDetails
    expect(ratingsRequests).toBe(1);

    const recorded = await page.evaluate(
      () => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [],
    );
    violations.push(...recorded);
    expect(violations).toEqual([]);

    const accessibility = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });

  test('completes full 4-step guest booking with 428 email challenge and pending receipt modal', async ({
    page,
  }) => {
    // Pin browser clock to 08:00 America/New_York so the 10:00 AM slot is always in the future.
    await page.clock.setFixedTime(new Date('2026-12-28T13:00:00Z'));

    let attempts = 0;
    const seenKeys: Array<string | null> = [];

    await page.route('**/api/v1/appointments', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      attempts += 1;
      seenKeys.push(route.request().headers()['idempotency-key'] ?? null);
      if (attempts === 1) {
        return route.fulfill({
          status: 428,
          json: { detail: 'Enter the 16-character verification code emailed to you.' },
        });
      }
      expect(route.request().headers()['x-booking-email-code']).toBe('AbCd1234EfGh5678');
      return route.fulfill({
        status: 201,
        json: {
          id: 42,
          publicId: 'TF-0042',
          customerName: 'Alex Morgan',
          customerEmail: 'alex@example.com',
          customerPhone: '555-0199',
          barberName: 'Alex the Barber',
          bookingDate: '2026-12-29',
          bookingTime: '10:00',
          serviceType: 'The Executive Package',
          status: 'PENDING',
          createdAt: '2026-12-27T12:00:00Z',
          updatedAt: '2026-12-27T12:00:00Z',
        },
      });
    });

    await page.goto('/');

    // Click Lookbook card -> jumps straight to Step 2
    await page
      .getByRole('button', { name: /The Executive Package/i })
      .first()
      .click();
    await expect(page.getByRole('heading', { name: /2\. Choose Your Barber/i })).toBeVisible();

    await page.getByRole('button', { name: /Alex the Barber/i }).click();
    await page.getByRole('button', { name: /Continue to Date & Time/i }).click();

    await expect(page.getByRole('heading', { name: /3\. Select Date & Time/i })).toBeVisible();
    await page.getByRole('button', { name: '10:00 AM' }).click();
    await page.getByRole('button', { name: /Continue to Details/i }).click();

    await page.getByLabel('Full Name').fill('Alex Morgan');
    await page.getByLabel('Email Address').fill('alex@example.com');
    await page.getByLabel('Phone Number').fill('555-0199');
    await page.getByRole('button', { name: /Request Booking/i }).click();

    // 428 email challenge appears
    await expect(page.getByLabel(/Email Verification Code/i)).toBeVisible();
    await page.getByLabel(/Email Verification Code/i).fill('AbCd1234EfGh5678');
    await page.getByRole('button', { name: /Verify & Request Booking/i }).click();

    // Pending receipt modal opens with same Idempotency-Key reused
    await expect(page.getByRole('heading', { name: /Booking Request Received/i })).toBeVisible();
    await expect(page.getByRole('dialog').getByText('TF-0042')).toBeVisible();
    expect(seenKeys[0]).toBeTruthy();
    expect(seenKeys[1]).toBe(seenKeys[0]);

    // Escape closes receipt modal
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('serves health endpoint and dynamic robots.txt / sitemap.xml metadata routes', async ({
    request,
  }) => {
    const health = await request.get('/api/health');
    expect(health.status()).toBe(200);
    await expect(health.json()).resolves.toEqual({ status: 'ok' });

    const robots = await request.get('/robots.txt');
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain('Disallow: /admin');

    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).toContain('<urlset');
  });
});
