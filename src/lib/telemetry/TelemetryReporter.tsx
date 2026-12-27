'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import {
  ClientTelemetry,
  sendTelemetryBeacon,
  telemetryOptionsFrom,
  telemetryRouteFromPathname,
  type TelemetryRoute,
} from './client-telemetry';

/**
 * Starts anonymous Web Vitals and uncaught error reporting when `NEXT_PUBLIC_TELEMETRY_SAMPLE_RATE`
 * is configured in `(0, 1]`. Off by default with zero observer code loaded.
 */
export function TelemetryReporter() {
  const pathname = usePathname() ?? '/';
  const routeRef = useRef<TelemetryRoute>(telemetryRouteFromPathname(pathname));

  useEffect(() => {
    routeRef.current = telemetryRouteFromPathname(pathname);
  }, [pathname]);

  useEffect(() => {
    const options = telemetryOptionsFrom(process.env.NEXT_PUBLIC_TELEMETRY_SAMPLE_RATE);
    const client = new ClientTelemetry(sendTelemetryBeacon, options);
    if (!client.active) return;

    const initialRoute = routeRef.current;
    let stopped = false;
    let stopVitals: (() => void) | undefined;

    void import('./web-vitals')
      .then(({ observeWebVitals }) => {
        if (!stopped) stopVitals = observeWebVitals(client, initialRoute);
      })
      .catch(() => undefined);

    const onError = () => client.reportError('JS_ERROR', routeRef.current);
    const onRejection = () => client.reportError('UNHANDLED_REJECTION', routeRef.current);

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);

    return () => {
      stopped = true;
      stopVitals?.();
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  return null;
}
