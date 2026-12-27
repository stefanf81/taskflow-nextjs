'use client';

import { useEffect, useMemo, useState } from 'react';
import { openingHoursRows } from '@taskflow/domain';
import type { RetailProductResponse } from '@taskflow/schemas';
import type { BarberRating } from '@/types/api';
import { catalogApi, reviewsApi } from '@/lib/api/endpoints';
import { formatUsd } from '@/lib/format';
import { useShopClock } from '@/lib/shop/shop-context';
import { Icon } from '@/components/ui/Icon';
import { clockIcon } from '@/components/ui/icons/clock';
import { packageIcon } from '@/components/ui/icons/package';
import { starIcon } from '@/components/ui/icons/star';

export function ShopDetails() {
  const { rules } = useShopClock();
  const [products, setProducts] = useState<RetailProductResponse[]>([]);
  const [ratings, setRatings] = useState<BarberRating[]>([]);
  const [loaded, setLoaded] = useState(false);

  const hoursRows = useMemo(() => openingHoursRows(rules), [rules]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.allSettled([
      catalogApi.listProducts(controller.signal),
      reviewsApi.listRatings(controller.signal),
    ]).then(([prodRes, ratRes]) => {
      if (controller.signal.aborted) return;
      if (prodRes.status === 'fulfilled') setProducts(prodRes.value);
      if (ratRes.status === 'fulfilled') setRatings(ratRes.value);
      setLoaded(true);
    });
    return () => controller.abort();
  }, []);

  return (
    <section
      aria-label="Shop details, grooming products, and barber ratings"
      className="mt-16 grid grid-cols-1 lg:grid-cols-3 gap-6"
    >
      {/* Opening Hours */}
      <div className="card p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <Icon icon={clockIcon} className="size-5 text-accent" />
          <h2 className="text-base font-black uppercase tracking-tight text-white">
            Opening Hours
          </h2>
        </div>
        <dl className="space-y-2.5 text-xs sm:text-sm">
          {hoursRows.map((row) => (
            <div
              key={row.days}
              className="flex items-center justify-between gap-4 py-1.5 border-b border-white/5 last:border-0"
            >
              <dt className="font-semibold text-zinc-300">{row.days}</dt>
              <dd className={row.hours ? 'text-accent font-semibold' : 'text-zinc-500'}>
                {row.hours ?? 'Closed'}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {/* Retail Grooming Products */}
      <div className="card p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <Icon icon={packageIcon} className="size-5 text-accent" />
          <h2 className="text-base font-black uppercase tracking-tight text-white">
            In-Shop Apothecary
          </h2>
        </div>
        {!loaded ? (
          <p className="text-xs text-zinc-500 py-4">Loading grooming products…</p>
        ) : products.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4">
            Ask your barber in-shop about our current grooming essentials.
          </p>
        ) : (
          <ul className="space-y-3">
            {products.map((product) => (
              <li
                key={product.id}
                className="flex items-start justify-between gap-3 py-1.5 border-b border-white/5 last:border-0"
              >
                <div>
                  <p className="text-sm font-bold text-zinc-100">{product.name}</p>
                  {product.sizeLabel ? (
                    <p className="text-xs text-zinc-400 mt-0.5">{product.sizeLabel}</p>
                  ) : null}
                </div>
                <span className="text-xs font-bold text-accent shrink-0">
                  {formatUsd(product.price)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Verified Barber Ratings */}
      <div className="card p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <Icon icon={starIcon} className="size-5 text-accent" />
          <h2 className="text-base font-black uppercase tracking-tight text-white">
            Barber Ratings
          </h2>
        </div>
        {!loaded ? (
          <p className="text-xs text-zinc-500 py-4">Loading ratings…</p>
        ) : ratings.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4">
            Be the first to rate your stylist after your appointment.
          </p>
        ) : (
          <ul className="space-y-3">
            {ratings.map((item) => (
              <li
                key={item.barberName}
                className="flex items-center justify-between gap-3 py-1.5 border-b border-white/5 last:border-0"
              >
                <div>
                  <p className="text-sm font-bold text-zinc-100">{item.barberName}</p>
                  <p className="text-xs text-zinc-400">
                    {item.reviewCount} {item.reviewCount === 1 ? 'review' : 'reviews'}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-accent/10 text-accent border border-accent/20">
                  {item.reviewCount > 0 ? `${item.averageRating.toFixed(1)} ★` : 'New'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
