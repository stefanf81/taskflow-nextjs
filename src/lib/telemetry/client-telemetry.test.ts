import { describe, expect, it, vi } from 'vitest';
import {
  ClientTelemetry,
  telemetryOptionsFrom,
  telemetryRouteFromPathname,
  type TelemetryEvent,
} from './client-telemetry';

describe('ClientTelemetry', () => {
  it('stays disabled unless sample rate is in (0, 1]', () => {
    expect(telemetryOptionsFrom(undefined).enabled).toBe(false);
    expect(telemetryOptionsFrom('0').enabled).toBe(false);
    expect(telemetryOptionsFrom('-0.5').enabled).toBe(false);
    expect(telemetryOptionsFrom('1.5').enabled).toBe(false);
    expect(telemetryOptionsFrom('0.25')).toEqual({ enabled: true, sampleRate: 0.25 });
  });

  it('maps Next.js pathnames to closed route templates without leaking URLs', () => {
    expect(telemetryRouteFromPathname('/')).toBe('LANDING');
    expect(telemetryRouteFromPathname('/customer')).toBe('CUSTOMER');
    expect(telemetryRouteFromPathname('/customer/book')).toBe('BOOKING');
    expect(telemetryRouteFromPathname('/admin/appointments')).toBe('ADMIN');
    expect(telemetryRouteFromPathname('/admin/calendar')).toBe('ADMIN');
    expect(telemetryRouteFromPathname('/unknown/TF-1234')).toBe('OTHER');
  });

  it('caps events at 20 per page load and rejects out-of-range measurements', () => {
    const sent: TelemetryEvent[] = [];
    const send = vi.fn(async (event: TelemetryEvent) => {
      sent.push(event);
    });
    const telemetry = new ClientTelemetry(send, { enabled: true, sampleRate: 1 }, () => 0);

    telemetry.performance('CLS', 'LANDING', 99); // > 10 rejected
    telemetry.performance('LCP', 'LANDING', -1); // < 0 rejected
    expect(sent).toHaveLength(0);

    for (let i = 0; i < 25; i += 1) {
      telemetry.performance('LCP', 'LANDING', 1200);
    }
    expect(sent).toHaveLength(20);
    expect(sent[0]).toEqual({ platform: 'WEB', route: 'LANDING', name: 'LCP', value: 1200 });
  });
});
