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
import { authApi } from '@/lib/api/endpoints';

interface AdminEventsContextValue {
  /** Monotonic counter incremented whenever the SSE stream signals an appointment change. */
  appointmentsVersion: number;
  liveUpdatesEvicted: boolean;
  resumeLiveUpdates: () => void;
}

const AdminEventsContext = createContext<AdminEventsContextValue | null>(null);

export function AdminEventsProvider({ children }: { children: ReactNode }) {
  const [appointmentsVersion, setAppointmentsVersion] = useState(0);
  const [liveUpdatesEvicted, setLiveUpdatesEvicted] = useState(false);
  const [connectAttempt, setConnectAttempt] = useState(0);
  const sourceRef = useRef<EventSource | null>(null);

  const resumeLiveUpdates = useCallback(() => {
    setLiveUpdatesEvicted(false);
    setConnectAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/v1/appointments/events', { withCredentials: true });
    sourceRef.current = source;

    const bump = () => setAppointmentsVersion((v) => v + 1);
    const onEvicted = () => {
      setLiveUpdatesEvicted(true);
      source.close();
    };

    source.addEventListener('appointment-created', bump);
    source.addEventListener('appointment-updated', bump);
    source.addEventListener('appointment-deleted', bump);
    source.addEventListener('message', bump);
    source.addEventListener('evicted', onEvicted);

    source.onerror = () => {
      // Probe session via HEAD /api/v1/auth/me so an expired access cookie triggers silent refresh.
      void authApi.pingSession().catch(() => undefined);
    };

    return () => {
      source.close();
      if (sourceRef.current === source) {
        sourceRef.current = null;
      }
    };
  }, [connectAttempt]);

  const value = useMemo(
    () => ({ appointmentsVersion, liveUpdatesEvicted, resumeLiveUpdates }),
    [appointmentsVersion, liveUpdatesEvicted, resumeLiveUpdates],
  );

  return <AdminEventsContext.Provider value={value}>{children}</AdminEventsContext.Provider>;
}

export function useAdminEvents(): AdminEventsContextValue {
  const ctx = useContext(AdminEventsContext);
  if (!ctx) throw new Error('useAdminEvents must be used inside AdminEventsProvider');
  return ctx;
}
