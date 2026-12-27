import type { ClientTelemetry, TelemetryRoute } from './client-telemetry';

interface LayoutShift extends PerformanceEntry {
  value: number;
  hadRecentInput: boolean;
}

/**
 * Native Web Vitals observers only (no resource entries, DOM attribution, or URLs).
 * Attributes FCP, LCP, and session-window CLS to the initial route, flushing LCP and CLS at first
 * page hide.
 */
export function observeWebVitals(
  telemetry: ClientTelemetry,
  initialRoute: TelemetryRoute,
): () => void {
  if (
    !telemetry.active ||
    typeof PerformanceObserver === 'undefined' ||
    typeof document === 'undefined'
  ) {
    return () => undefined;
  }

  const observers: PerformanceObserver[] = [];
  let lcp: number | undefined;
  let cls = 0;
  let windowValue = 0;
  let firstShift = 0;
  let lastShift = 0;
  let fcpSent = false;
  let finished = false;

  const observe = (type: string, process: (entries: PerformanceEntry[]) => void) => {
    if (!PerformanceObserver.supportedEntryTypes?.includes(type)) return;
    const observer = new PerformanceObserver((list) => process(list.getEntries()));
    try {
      observer.observe({ type, buffered: true });
      observers.push(observer);
    } catch {
      observer.disconnect();
    }
  };

  observe('paint', (entries) => {
    for (const entry of entries) {
      if (entry.name === 'first-contentful-paint' && !fcpSent) {
        fcpSent = true;
        telemetry.performance('FCP', initialRoute, entry.startTime);
      }
    }
  });

  observe('largest-contentful-paint', (entries) => {
    for (const entry of entries) {
      lcp = entry.startTime;
    }
  });

  const measuresLayoutShift = Boolean(
    PerformanceObserver.supportedEntryTypes?.includes('layout-shift'),
  );

  observe('layout-shift', (entries) => {
    for (const raw of entries) {
      const entry = raw as LayoutShift;
      if (entry.hadRecentInput) continue;
      if (
        windowValue > 0 &&
        entry.startTime - lastShift < 1000 &&
        entry.startTime - firstShift < 5000
      ) {
        windowValue += entry.value;
      } else {
        firstShift = entry.startTime;
        windowValue = entry.value;
      }
      lastShift = entry.startTime;
      cls = Math.max(cls, windowValue);
    }
  });

  const cleanup = () => {
    for (const observer of observers) observer.disconnect();
    document.removeEventListener('visibilitychange', onHidden);
    window.removeEventListener('pagehide', finish);
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    cleanup();
    if (lcp !== undefined) telemetry.performance('LCP', initialRoute, lcp);
    if (measuresLayoutShift) telemetry.performance('CLS', initialRoute, cls);
  };

  const onHidden = () => {
    if (document.visibilityState === 'hidden') finish();
  };

  document.addEventListener('visibilitychange', onHidden);
  window.addEventListener('pagehide', finish, { once: true });
  return cleanup;
}
