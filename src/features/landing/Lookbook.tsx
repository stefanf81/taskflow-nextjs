'use client';

import { Icon } from '@/components/ui/Icon';
import { crownIcon } from '@/components/ui/icons/crown';
import { scissorsIcon } from '@/components/ui/icons/scissors';
import { sparklesIcon } from '@/components/ui/icons/sparkles';
import { windIcon } from '@/components/ui/icons/wind';

export interface LookbookSelection {
  serviceId: number;
  serviceName: string;
  category: string;
}

export interface LookbookStyle extends LookbookSelection {
  id: string;
  name: string;
  tag: string;
  description: string;
  icon: string;
}

/**
 * Matches the seeded catalog services (`V5__create_service_catalog.sql`) by both id and name.
 * The wizard resolves by id first, then case-insensitive exact name, and falls back to the card's
 * category with a clear notice if the owner retired that service.
 */
export const LOOKBOOK_STYLES: readonly LookbookStyle[] = [
  {
    id: 'classic-cut',
    serviceId: 1,
    name: 'Executive Scissor Cut',
    serviceName: 'Classic Haircut',
    category: 'hair',
    tag: 'Signature',
    description: 'Precision scissor work tailored to head shape, finished with a hot towel.',
    icon: scissorsIcon,
  },
  {
    id: 'skin-fade',
    serviceId: 2,
    name: 'Midnight Skin Fade',
    serviceName: 'Modern Skin Fade',
    category: 'hair',
    tag: 'Most Popular',
    description: 'Seamless zero-guard blend with razor-sharp line-up and matte finish.',
    icon: windIcon,
  },
  {
    id: 'beard-trim',
    serviceId: 3,
    name: 'Hot Towel Beard Sculpture',
    serviceName: 'Beard Trim & Shave',
    category: 'beard',
    tag: 'Beard Care',
    description:
      'Straight-razor beard detailing, aromatic steam towel, and soothing pre-shave oil.',
    icon: sparklesIcon,
  },
  {
    id: 'executive-package',
    serviceId: 5,
    name: 'The Executive Package',
    serviceName: 'The Executive Package',
    category: 'combo',
    tag: 'Full Ritual',
    description: 'Classic Haircut, full Beard Shave, facial wash, and essential-oil head massage.',
    icon: crownIcon,
  },
];

interface LookbookProps {
  onSelectStyle: (selection: LookbookSelection) => void;
}

export function Lookbook({ onSelectStyle }: LookbookProps) {
  return (
    <section aria-labelledby="lookbook-heading" className="mb-16">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-accent mb-1">
            Signature Lookbook
          </p>
          <h2
            id="lookbook-heading"
            className="text-2xl font-black uppercase tracking-tight text-white"
          >
            Select a Style to Start Booking
          </h2>
        </div>
        <p className="text-xs text-zinc-400">
          Pick a curated look to pre-select its matching service below.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {LOOKBOOK_STYLES.map((style) => (
          <button
            key={style.id}
            type="button"
            onClick={() =>
              onSelectStyle({
                serviceId: style.serviceId,
                serviceName: style.serviceName,
                category: style.category,
              })
            }
            className="card p-6 text-left group cursor-pointer flex flex-col justify-between gap-4"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <span className="inline-flex items-center justify-center size-10 rounded-xl bg-accent/10 text-accent border border-accent/20">
                  <Icon icon={style.icon} className="size-5" />
                </span>
                <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-white/5 text-zinc-300 border border-white/10">
                  {style.tag}
                </span>
              </div>
              <h3 className="text-base font-extrabold text-white group-hover:text-accent transition-colors mb-1.5">
                {style.name}
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">{style.description}</p>
            </div>
            <span className="text-xs font-bold uppercase tracking-wider text-accent">
              Book this style &rarr;
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
