import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const MOCK_SHOP = {
  timeZone: 'America/New_York',
  maxAdvanceDays: 90,
  announcement: 'Welcome to TaskFlow Next.js',
  openingHours: [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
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
  },
  {
    id: 2,
    name: 'Skin Fade',
    category: 'hair',
    price: 40,
    durationMinutes: 45,
    description: 'Seamless zero-guard fade with crisp line-up.',
  },
];

const MOCK_BARBERS = [
  { id: 1, name: 'Alex the Barber' },
  { id: 2, name: 'Sara the Stylist' },
];

test.describe('TaskFlow Next.js Landing & Security', () => {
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

  test('renders landing page with security headers and passes axe-core WCAG AA checks', async ({
    page,
  }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);

    const headers = response?.headers() ?? {};
    expect(headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['content-security-policy']).toContain("font-src 'self'");

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Luxury Barber');
    await expect(page.getByText('Welcome to TaskFlow Next.js')).toBeVisible();
    await expect(page.getByText('Classic Haircut')).toBeVisible();

    const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(accessibility.violations).toEqual([]);
  });

  test('navigates through the 4-step booking wizard and opens sign-in modal', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('button', { name: /Classic Haircut/i }).click();
    await page.getByRole('button', { name: /Continue to Stylist/i }).click();

    await expect(page.getByRole('heading', { name: /2\. Choose Your Barber/i })).toBeVisible();
    await page.getByRole('button', { name: /Alex the Barber/i }).click();
    await page.getByRole('button', { name: /Continue to Date & Time/i }).click();

    await expect(page.getByRole('heading', { name: /3\. Select Date & Time/i })).toBeVisible();

    await page.getByRole('button', { name: /^Sign in$/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /Close sign in dialog/i }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('serves lightweight health endpoint for local container checks', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.status()).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: 'ok' });
  });
});
