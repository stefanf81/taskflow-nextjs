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
import {
  DEFAULT_SHOP_RULES,
  isOpenAt,
  shopWallClock,
  toLocalDateString,
  type ShopRules,
  type WallClock,
} from '@taskflow/domain';
import type { ShopInfoResponse } from '@taskflow/schemas';
import { shopApi } from '@/lib/api/endpoints';
import { msUntilNextMidnight } from '@/lib/time-utils';

interface ShopClockContextValue {
  shopInfo: ShopInfoResponse | null;
  loaded: boolean;
  loadFailed: boolean;
  rules: ShopRules;
  announcement: string;
  /** `null` until `/public/shop` has answered (prevents layout jump / wrong initial badge). */
  openNow: boolean | null;
  now: WallClock;
  today: string;
  reloadShopInfo: () => Promise<void>;
}

const ShopClockContext = createContext<ShopClockContextValue | null>(null);

export function ShopClockProvider({ children }: { children: ReactNode }) {
  const [shopInfo, setShopInfo] = useState<ShopInfoResponse | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [clockTick, setClockTick] = useState(0);

  const reloadShopInfo = useCallback(async () => {
    try {
      const info = await shopApi.getShopInfo();
      setShopInfo(info);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    shopApi
      .getShopInfo(controller.signal)
      .then((info) => {
        setShopInfo(info);
        setLoadFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadFailed(true);
        }
      });
    return () => controller.abort();
  }, []);

  const rules = useMemo<ShopRules>(
    () =>
      shopInfo
        ? { maxAdvanceDays: shopInfo.maxAdvanceDays, openingHours: shopInfo.openingHours }
        : DEFAULT_SHOP_RULES,
    [shopInfo],
  );

  // Re-evaluate openNow every minute, on tab visibility change, and at the shop's midnight.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setClockTick((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    const minuteTimer = setInterval(() => setClockTick((n) => n + 1), 60_000);
    const delay = msUntilNextMidnight(shopInfo?.timeZone ?? null);
    const midnightTimer = setTimeout(() => setClockTick((n) => n + 1), delay + 250);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(minuteTimer);
      clearTimeout(midnightTimer);
    };
  }, [shopInfo?.timeZone, clockTick]);

  const value = useMemo<ShopClockContextValue>(() => {
    void clockTick;
    const now = shopWallClock(shopInfo?.timeZone ?? null);
    const today = toLocalDateString(now);
    const openNow = shopInfo ? isOpenAt(now, rules) : null;
    const announcement = shopInfo?.announcement ?? '';
    return {
      shopInfo,
      loaded: shopInfo !== null,
      loadFailed,
      rules,
      announcement,
      openNow,
      now,
      today,
      reloadShopInfo,
    };
  }, [shopInfo, loadFailed, rules, clockTick, reloadShopInfo]);

  return <ShopClockContext.Provider value={value}>{children}</ShopClockContext.Provider>;
}

export function useShopClock(): ShopClockContextValue {
  const ctx = useContext(ShopClockContext);
  if (!ctx) throw new Error('useShopClock must be used inside ShopClockProvider');
  return ctx;
}
