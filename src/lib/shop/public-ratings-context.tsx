'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { BarberRating } from '@/types/api';
import { reviewsApi } from '@/lib/api/endpoints';
import type { RatingsDisplayState } from '@/features/booking/stylist-profiles';

interface PublicRatingsContextValue {
  ratings: BarberRating[];
  ratingsState: RatingsDisplayState;
}

const PublicRatingsContext = createContext<PublicRatingsContextValue | null>(null);

/**
 * Shares a single `GET /api/v1/reviews/public/barber-ratings` request across landing sections
 * (`BookingWizard` and `ShopDetails`) so the landing page never fetches ratings twice.
 */
export function PublicRatingsProvider({ children }: { children: ReactNode }) {
  const [ratings, setRatings] = useState<BarberRating[]>([]);
  const [ratingsState, setRatingsState] = useState<RatingsDisplayState>('loading');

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
  }, []);

  const value = useMemo(() => ({ ratings, ratingsState }), [ratings, ratingsState]);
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
  }, [ctx]);

  return ctx ?? { ratings: localRatings, ratingsState: localState };
}
