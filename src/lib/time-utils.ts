import { parseLocalDate, shopWallClock, toLocalDateString } from '@taskflow/domain';

export {
  DEFAULT_TIME_SLOTS,
  type WallClock,
  computeEstimatedEndTime,
  formatMinutesToTimeString,
  formatTime12Hour,
  isOverdue,
  isSlotInPast,
  parseLocalDate,
  parseTimeToMinutes,
  shopWallClock,
  toLocalDateString,
} from '@taskflow/domain';

const LOCAL_DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

export function formatLocalDate(dateStr: string): string {
  if (!dateStr) return '';
  const date = parseLocalDate(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return LOCAL_DATE_FORMAT.format(date);
}

const MIDNIGHT_SEARCH_MINUTES = 26 * 60;

export function msUntilNextMidnight(timeZone: string | null, instant: Date = new Date()): number {
  if (!timeZone) {
    const next = new Date(instant);
    next.setHours(24, 0, 0, 0);
    return next.getTime() - instant.getTime();
  }
  const today = toLocalDateString(shopWallClock(timeZone, instant));
  const base = instant.getTime() - (instant.getUTCSeconds() * 1000 + instant.getUTCMilliseconds());
  const isNextDay = (minutes: number): boolean =>
    toLocalDateString(shopWallClock(timeZone, new Date(base + minutes * 60_000))) !== today;

  let low = 0;
  let high = MIDNIGHT_SEARCH_MINUTES;
  if (!isNextDay(high)) {
    return 86_400_000;
  }
  while (high - low > 1) {
    const mid = (low + high) >>> 1;
    if (isNextDay(mid)) {
      high = mid;
    } else {
      low = mid;
    }
  }
  return base + high * 60_000 - instant.getTime();
}
