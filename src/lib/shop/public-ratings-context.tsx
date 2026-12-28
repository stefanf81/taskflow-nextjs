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
import type { BarberRating } from '@/types/api';
import { reviewsApi } from '@/lib/api/endpoints';
import type { RatingsDisplayState } from '@/features/booking/stylist-profiles';

interface PublicRatingsContextValue {
  ratings: BarberRating[];
  ratingsState: RatingsDisplayState;
  refreshRatings: () => void;
}

const PublicRatingsContext = createContext<PublicRatingsContextValue | null>(null);

/**
 * Shares a single `GET /api/v1/reviews/public/barber-ratings` request across landing sections
 * (`BookingWizard`, `ShopDetails`, `PostBookingActions`) so the landing page never fetches ratings
 * twice and refreshes ratings cleanly after a new review is submitted.
 */
export function PublicRatingsProvider({ children }: { children: ReactNode }) {
  const [ratings, setRatings] = useState<BarberRating[]>([]);
  const [ratingsState, setRatingsState] = useState<RatingsDisplayState>('loading');
  const [refreshTick, setRefreshTick] = useState(0);

  const refreshRatings = useCallback(() => {
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    reviewsApi
      .listRatings(controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) {
          setRatings(list);
          setRatingsState('ready');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setRatingsState('error');
        }
      });
    return () => controller.abort();
  }, [refreshTick]);

  const value = useMemo(
    () => ({ ratings, ratingsState, refreshRatings }),
    [ratings, ratingsState, refreshRatings],
  );
  return <PublicRatingsContext.Provider value={value}>{children}</PublicRatingsContext.Provider>;
}

/**
 * Reads shared barber ratings when inside `PublicRatingsProvider`, or fetches them once locally
 * when mounted standalone (e.g. `/customer/book` or unit tests).
 */
export function usePublicRatings(): PublicRatingsContextValue {
  const ctx = useContext(PublicRatingsContext);
  const [localRatings, setLocalRatings] = useState<BarberRating[]>([]);
  const [localState, setLocalState] = useState<RatingsDisplayState>('loading');
  const [localTick, setLocalTick] = useState(0);

  const localRefresh = useCallback(() => {
    setLocalTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (ctx !== null) return;
    const controller = new AbortController();
    reviewsApi
      .listRatings(controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) {
          setLocalRatings(list);
          setLocalState('ready');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLocalState('error');
        }
      });
    return () => controller.abort();
  }, [ctx, localTick]);

  return ctx ?? { ratings: localRatings, ratingsState: localState, refreshRatings: localRefresh };
}
