'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { sessionCoordinator } from '@/lib/api/http-client';

interface FlashContextValue {
  errorMessage: string | null;
  successMessage: string | null;
  setErrorMessage: (msg: string | null) => void;
  setSuccessMessage: (msg: string | null) => void;
  clearMessages: () => void;
}

const FlashContext = createContext<FlashContextValue | null>(null);

export function FlashProvider({ children }: { children: ReactNode }) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const clearMessages = useCallback(() => {
    setErrorMessage(null);
    setSuccessMessage(null);
  }, []);

  // Wipe private customer names, booking references, and error notices on any session transition.
  useEffect(() => {
    return sessionCoordinator.onSessionChanged(() => {
      clearMessages();
    });
  }, [clearMessages]);

  const value = useMemo<FlashContextValue>(
    () => ({
      errorMessage,
      successMessage,
      setErrorMessage,
      setSuccessMessage,
      clearMessages,
    }),
    [errorMessage, successMessage, clearMessages],
  );

  return <FlashContext.Provider value={value}>{children}</FlashContext.Provider>;
}

export function useFlash(): FlashContextValue {
  const ctx = useContext(FlashContext);
  if (!ctx) throw new Error('useFlash must be used inside FlashProvider');
  return ctx;
}
