'use client';

import { useState } from 'react';
import { useShopClock } from '@/lib/shop/shop-context';
import { Icon } from '@/components/ui/Icon';
import { sparklesIcon } from '@/components/ui/icons/sparkles';
import { xIcon } from '@/components/ui/icons/x';

/**
 * Promo announcement bar driven by `GET /api/v1/appointments/public/shop` (`announcement`).
 * Renders nothing when the owner has cleared it or the visitor dismissed it.
 */
export function AnnouncementBar() {
  const { announcement } = useShopClock();
  const [dismissed, setDismissed] = useState(false);

  const text = announcement.trim();
  if (!text || dismissed) return null;

  return (
    <div
      role="region"
      aria-label="Shop announcement"
      className="bg-accent text-on-accent px-4 py-2 text-center text-xs font-bold tracking-wide relative"
    >
      <div className="max-w-5xl mx-auto flex items-center justify-center gap-2 pr-8">
        <Icon icon={sparklesIcon} className="size-3.5 shrink-0" />
        <span>{text}</span>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss announcement"
        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-page/10 cursor-pointer"
      >
        <Icon icon={xIcon} className="size-3.5" />
      </button>
    </div>
  );
}
