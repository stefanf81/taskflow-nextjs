'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { appointmentEventSchema } from '@taskflow/schemas';
import { authApi } from '@/lib/api/endpoints';
import { sessionCoordinator } from '@/lib/api/http-client';

const READY_STATE_CLOSED = 2;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
const OWN_ECHO_WINDOW_MS = 10_000;
const APPOINTMENT_EVENT_NAMES = [
  'appointment.created',
  'appointment.updated',
  'appointment.deleted',
] as const;

export type EventSourceFactory = (url: string, init: EventSourceInit) => EventSource | null;

const defaultEventSourceFactory: EventSourceFactory = (url, init) =>
  typeof EventSource === 'undefined' ? null : new EventSource(url, init);

interface AdminEventsContextValue {
  /** Monotonic counter incremented whenever the SSE stream signals an appointment change. */
  appointmentsVersion: number;
  connected: boolean;
  liveUpdatesEvicted: boolean;
  resumeLiveUpdates: () => void;
  /** Suppresses the duplicate SSE echo for a mutation initiated by this tab. */
  expectOwnChange: (id: number) => (succeeded: boolean) => void;
}

const AdminEventsContext = createContext<AdminEventsContextValue | null>(null);

function parseAppointmentEventId(raw: string): number | null {
  try {
    const parsed = appointmentEventSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.appointmentId : null;
  } catch {
    return null;
  }
}

interface AdminEventsProviderProps {
  children: ReactNode;
  eventSourceFactory?: EventSourceFactory;
}

export function AdminEventsProvider({
  children,
  eventSourceFactory = defaultEventSourceFactory,
}: AdminEventsProviderProps) {
  const [appointmentsVersion, setAppointmentsVersion] = useState(0);
  const [connected, setConnected] = useState(false);
  const [liveUpdatesEvicted, setLiveUpdatesEvicted] = useState(false);

  const sourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const everOpenedRef = useRef(false);
  const wantedRef = useRef(false);
  const evictedRef = useRef(false);
  const ownChangesRef = useRef(new Map<number, { echoed: boolean; until: number }>());

  const bumpVersion = useCallback(() => {
    setAppointmentsVersion((v) => v + 1);
  }, []);

  const closeStream = useCallback((markEvicted = false) => {
    ownChangesRef.current.clear();
    wantedRef.current = false;
    evictedRef.current = markEvicted;
    setLiveUpdatesEvicted(markEvicted);
    reconnectAttemptsRef.current = 0;

    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (sourceRef.current) {
      sourceRef.current.close();
      sourceRef.current = null;
    }
    setConnected(false);
  }, []);

  const isOwnEcho = useCallback((id: number): boolean => {
    const entry = ownChangesRef.current.get(id);
    if (!entry || entry.echoed) return false;
    if (entry.until === Infinity) {
      entry.echoed = true;
      return true;
    }
    ownChangesRef.current.delete(id);
    return entry.until >= Date.now();
  }, []);

  const openStreamRef = useRef<() => void>(() => undefined);

  const handleClosed = useCallback(
    (source: EventSource) => {
      if (sourceRef.current !== source) return;
      source.close();
      sourceRef.current = null;
      if (!wantedRef.current) return;

      const delay = Math.min(
        RECONNECT_MAX_MS,
        RECONNECT_BASE_MS * 2 ** reconnectAttemptsRef.current,
      );
      reconnectAttemptsRef.current += 1;
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        if (wantedRef.current) {
          openStreamRef.current();
        }
      }, delay);

      // Keep active views fresh while reconnecting, and probe session so expired access cookies
      // trigger silent refresh via apiRequest before the next reconnect attempt.
      bumpVersion();
      void authApi.pingSession().catch(() => undefined);
    },
    [bumpVersion],
  );

  const openStream = useCallback(() => {
    const source = eventSourceFactory('/api/v1/appointments/events', {
      withCredentials: true,
    });
    if (!source) return;

    sourceRef.current = source;

    source.onopen = () => {
      if (sourceRef.current !== source) return;
      const shouldCatchUp = everOpenedRef.current || reconnectAttemptsRef.current > 0;
      everOpenedRef.current = true;
      reconnectAttemptsRef.current = 0;
      setConnected(true);
      if (shouldCatchUp) {
        bumpVersion();
      }
    };

    source.onerror = () => {
      if (sourceRef.current !== source) return;
      setConnected(false);
      if (source.readyState === READY_STATE_CLOSED) {
        handleClosed(source);
      }
    };

    const onAppointmentEvent = (event: Event) => {
      const data = (event as MessageEvent<unknown>).data;
      if (typeof data !== 'string') return;
      const id = parseAppointmentEventId(data);
      if (id === null || isOwnEcho(id)) return;
      bumpVersion();
    };

    for (const eventName of APPOINTMENT_EVENT_NAMES) {
      source.addEventListener(eventName, onAppointmentEvent);
    }

    source.addEventListener('evicted', () => {
      if (sourceRef.current !== source) return;
      closeStream(true);
    });
  }, [eventSourceFactory, bumpVersion, handleClosed, isOwnEcho, closeStream]);

  useEffect(() => {
    openStreamRef.current = openStream;
  }, [openStream]);

  const connect = useCallback(() => {
    wantedRef.current = true;
    if (sourceRef.current || reconnectTimerRef.current) return;
    openStream();
  }, [openStream]);

  const resumeLiveUpdates = useCallback(() => {
    if (!evictedRef.current) return;
    evictedRef.current = false;
    setLiveUpdatesEvicted(false);
    connect();
  }, [connect]);

  const expectOwnChange = useCallback(
    (id: number) => {
      const entry = { echoed: false, until: Infinity };
      ownChangesRef.current.set(id, entry);
      let settled = false;
      return (succeeded: boolean) => {
        if (settled || ownChangesRef.current.get(id) !== entry) return;
        settled = true;
        if (succeeded && !entry.echoed) {
          entry.until = Date.now() + OWN_ECHO_WINDOW_MS;
          return;
        }
        ownChangesRef.current.delete(id);
        if (!succeeded && entry.echoed) {
          bumpVersion();
        }
      };
    },
    [bumpVersion],
  );

  useEffect(() => {
    connect();

    const offSession = sessionCoordinator.onSessionChanged((kind) => {
      if (kind === 'ended') closeStream(false);
    });
    const offUnauthorized = sessionCoordinator.onUnauthorized(() => {
      closeStream(false);
    });

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && evictedRef.current) {
        resumeLiveUpdates();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      offSession();
      offUnauthorized();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      closeStream(false);
    };
  }, [connect, closeStream, resumeLiveUpdates]);

  const value = useMemo(
    () => ({
      appointmentsVersion,
      connected,
      liveUpdatesEvicted,
      resumeLiveUpdates,
      expectOwnChange,
    }),
    [appointmentsVersion, connected, liveUpdatesEvicted, resumeLiveUpdates, expectOwnChange],
  );

  return <AdminEventsContext.Provider value={value}>{children}</AdminEventsContext.Provider>;
}

export function useAdminEvents(): AdminEventsContextValue {
  const ctx = useContext(AdminEventsContext);
  if (!ctx) throw new Error('useAdminEvents must be used inside AdminEventsProvider');
  return ctx;
}
