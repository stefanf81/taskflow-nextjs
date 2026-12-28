export const TELEMETRY_ENDPOINT = '/api/v1/telemetry';
export const TELEMETRY_ROUTES = [
  'LANDING',
  'BOOKING',
  'CUSTOMER',
  'ADMIN',
  'AUTH',
  'OTHER',
] as const;

export type TelemetryRoute = (typeof TELEMETRY_ROUTES)[number];
export type TelemetryError = 'JS_ERROR' | 'UNHANDLED_REJECTION' | 'RENDER_ERROR';
export type TelemetryPerformance = 'LCP' | 'FCP' | 'CLS' | 'INP' | 'SCREEN_LOAD';

export interface TelemetryEvent {
  platform: 'WEB';
  route: TelemetryRoute;
  name: TelemetryError | TelemetryPerformance;
  value: number;
}

export interface TelemetryOptions {
  enabled: boolean;
  sampleRate: number;
}

export const DEFAULT_TELEMETRY_OPTIONS: Readonly<TelemetryOptions> = Object.freeze({
  enabled: false,
  sampleRate: 0.1,
});

/**
 * Off unless `NEXT_PUBLIC_TELEMETRY_SAMPLE_RATE` is in `(0, 1]`. Anything else keeps telemetry off.
 */
export function telemetryOptionsFrom(rate: unknown): Readonly<TelemetryOptions> {
  const sampleRate = typeof rate === 'number' || typeof rate === 'string' ? Number(rate) : NaN;
  return Number.isFinite(sampleRate) && sampleRate > 0 && sampleRate <= 1
    ? Object.freeze({ enabled: true, sampleRate })
    : DEFAULT_TELEMETRY_OPTIONS;
}

/**
 * Maps a Next.js route pathname to the closed telemetry route enum. Never forwards raw URLs,
 * query parameters, booking codes, or customer identifiers.
 */
export function telemetryRouteFromPathname(pathname: string): TelemetryRoute {
  if (pathname === '/' || pathname === '') return 'LANDING';
  if (pathname === '/customer/book' || pathname.startsWith('/customer/book/')) return 'BOOKING';
  if (pathname === '/customer' || pathname.startsWith('/customer/')) return 'CUSTOMER';
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return 'ADMIN';
  return 'OTHER';
}

/**
 * Privacy-first client telemetry: no IDs, persistence, queues, retries, raw errors, or external
 * SDK. At most 20 events per page load leave the browser as anonymous fire-and-forget requests.
 */
export class ClientTelemetry {
  readonly active: boolean;
  private remaining = 20;

  constructor(
    private readonly send: (event: TelemetryEvent) => Promise<unknown>,
    options: Readonly<TelemetryOptions> = DEFAULT_TELEMETRY_OPTIONS,
    random: () => number = Math.random,
  ) {
    this.active =
      options.enabled === true &&
      Number.isFinite(options.sampleRate) &&
      options.sampleRate > 0 &&
      options.sampleRate <= 1 &&
      random() < options.sampleRate;
  }

  reportError(name: TelemetryError, route: TelemetryRoute): void {
    if (!['JS_ERROR', 'UNHANDLED_REJECTION', 'RENDER_ERROR'].includes(name)) return;
    this.record(name, route, 0);
  }

  performance(name: TelemetryPerformance, route: TelemetryRoute, value: number): void {
    if (!['LCP', 'FCP', 'CLS', 'INP', 'SCREEN_LOAD'].includes(name)) return;
    this.record(name, route, value);
  }

  private record(name: TelemetryEvent['name'], route: TelemetryRoute, value: number): void {
    if (
      !this.active ||
      this.remaining <= 0 ||
      !TELEMETRY_ROUTES.includes(route) ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > (name === 'CLS' ? 10 : 600_000)
    ) {
      return;
    }
    this.remaining -= 1;
    try {
      void this.send({ platform: 'WEB', route, name, value }).catch(() => undefined);
    } catch {
      // Drop synchronous transport errors silently.
    }
  }
}

export function sendTelemetryBeacon(event: TelemetryEvent): Promise<unknown> {
  if (typeof fetch !== 'function') return Promise.resolve();
  return fetch(TELEMETRY_ENDPOINT, {
    method: 'POST',
    keepalive: true,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
  });
}
