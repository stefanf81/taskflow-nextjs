'use client';

import { useEffect, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { calendarIcon } from '@/components/ui/icons/calendar';

/** Mobile-only sticky jump bar to `#booking`, hidden whenever the booking wizard is on screen. */
export function BookBar() {
  const [bookingVisible, setBookingVisible] = useState(false);

  useEffect(() => {
    const target = document.getElementById('booking');
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setBookingVisible(Boolean(entry?.isIntersecting)),
      { threshold: 0.1 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  if (bookingVisible) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 sm:hidden p-3 bg-surface/95 backdrop-blur border-t border-white/10">
      <a href="#booking" className="btn btn-submit w-full">
        <Icon icon={calendarIcon} className="size-4" />
        Book an appointment
      </a>
    </div>
  );
}
