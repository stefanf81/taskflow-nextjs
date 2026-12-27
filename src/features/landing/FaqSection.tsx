'use client';

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { circleQuestionMarkIcon } from '@/components/ui/icons/circle-question-mark';

const FAQ_ITEMS = [
  {
    q: 'Do I need an account to book an appointment?',
    a: 'No — guests can book directly with their name, email, and phone number. Creating a free account lets you view all your upcoming visits and reschedule in one click.',
  },
  {
    q: 'How far in advance can I reserve a slot?',
    a: 'You can schedule up to our active booking window shown in the calendar. Same-day bookings are available whenever a barber has an open slot that has not started yet.',
  },
  {
    q: 'What if I choose "No Preference" for a stylist?',
    a: 'Our scheduling engine automatically assigns an available master barber for your selected service and time inside the booking transaction.',
  },
  {
    q: 'Can I reschedule or cancel my booking?',
    a: 'Yes — use your confirmation reference (for example TF-0042) and booking email in the Post-Booking Actions section below, or manage it from your Customer Portal.',
  },
];

export function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section aria-labelledby="faq-heading" className="mt-16">
      <div className="flex items-center gap-2.5 mb-6">
        <Icon icon={circleQuestionMarkIcon} className="size-5 text-accent" />
        <h2 id="faq-heading" className="text-xl font-black uppercase tracking-tight text-white">
          Frequently Asked Questions
        </h2>
      </div>
      <div className="space-y-3">
        {FAQ_ITEMS.map((item, idx) => {
          const isOpen = openIndex === idx;
          return (
            <div key={item.q} className="card overflow-hidden">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenIndex(isOpen ? null : idx)}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
              >
                <span className="text-sm font-bold text-zinc-100">{item.q}</span>
                <span className="text-accent font-bold text-lg leading-none" aria-hidden="true">
                  {isOpen ? '−' : '+'}
                </span>
              </button>
              {isOpen ? (
                <div className="px-5 pb-4 text-xs sm:text-sm text-zinc-400 leading-relaxed border-t border-white/5 pt-3">
                  {item.a}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
