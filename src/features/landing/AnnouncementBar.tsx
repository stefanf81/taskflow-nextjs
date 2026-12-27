'use client';

import { useState } from 'react';
import { useShopClock } from '@/lib/shop/shop-context';
import { Icon } from '@/components/ui/Icon';
import { sparklesIcon } from '@/components/ui/icons/sparkles';
import { xIcon } from '@/components/ui/icons/x';

/**
 * Promo announcement bar driven by `GET /api/v1/appointments/public/shop` (`announcement`).
 * Reserves its height while `/public/shop` is in flight so first paint never shifts downward when
 * the announcement arrives; collapses once dismissed, failed, or cleared by the owner.
 */
export function AnnouncementBar() {
  const { announcement, loaded, loadFailed } = useShopClock();
  const [dismissed, setDismissed] = useState(false);

  const text = announcement.trim();
  const hidden = dismissed || loadFailed || (loaded && !text);
  if (hidden) return null;

  return (
    <div
      role="region"
      aria-label="Shop announcement"
      aria-hidden={!loaded}
      className={`w-full h-[69px] sm:h-[53px] lg:h-[37px] bg-accent text-on-accent px-4 text-center text-xs font-bold tracking-wide relative flex items-center justify-center ${
        !loaded ? 'invisible' : ''
      }`}
    >
      <div className="max-w-5xl mx-auto flex items-center justify-center gap-2 pr-8 max-h-full overflow-hidden">
        <Icon icon={sparklesIcon} className="size-3.5 shrink-0" />
        <span>{text}</span>
      </div>
      {loaded ? (
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss announcement"
          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-page/10 cursor-pointer"
        >
          <Icon icon={xIcon} className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
