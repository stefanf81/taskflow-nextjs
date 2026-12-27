import {
  hoursOn,
  isoWeekday,
  parseLocalDate,
  parseTimeToMinutes,
  type OpeningHours,
  type ShopRules,
} from '@taskflow/domain';
import {
  datesOf,
  rangeOf,
  shiftDate,
  stepOf,
  type CalendarRange,
  type CalendarView,
} from '@taskflow/domain/src/calendar';
import type { CalendarAppointmentResponse } from '@/types/api';

export { datesOf, rangeOf, shiftDate, stepOf };
export type { CalendarRange, CalendarView };

const FALLBACK_HOURS: Pick<OpeningHours, 'opens' | 'closes'> = { opens: '09:00', closes: '17:00' };

export function hourLabel(hour: number): string {
  return `${hour % 12 || 12} ${hour >= 12 ? 'PM' : 'AM'}`;
}

export function hourOf(time: string): number {
  return Math.floor(parseTimeToMinutes(time) / 60);
}

/**
 * Computes hourly rows covering the shop's opening hours across `dates`, widened to include any
 * bookings that fall outside current opening hours.
 */
export function calendarHours(
  rules: ShopRules,
  dates: readonly string[],
  appointments: readonly Pick<CalendarAppointmentResponse, 'bookingTime'>[],
): number[] {
  const opening = dates
    .map((date) => hoursOn(rules, isoWeekday(parseLocalDate(date))))
    .filter((hours): hours is OpeningHours => hours !== undefined);
  if (opening.length === 0) opening.push({ dayOfWeek: 0, ...FALLBACK_HOURS });

  let first = Math.min(...opening.map((hours) => hourOf(hours.opens)));
  let last = Math.max(
    ...opening.map((hours) => Math.ceil(parseTimeToMinutes(hours.closes) / 60) - 1),
  );
  for (const appointment of appointments) {
    const hour = hourOf(appointment.bookingTime);
    first = Math.min(first, hour);
    last = Math.max(last, hour);
  }
  return Array.from({ length: Math.max(last - first + 1, 0) }, (_, index) => first + index);
}

export type CalendarCell = readonly CalendarAppointmentResponse[];

export interface CalendarRow {
  hour: number;
  cells: readonly CalendarCell[];
}

export function buildGrid(
  appointments: readonly CalendarAppointmentResponse[],
  columnKeys: readonly string[],
  columnOf: (appointment: CalendarAppointmentResponse) => string,
  hours: readonly number[],
): CalendarRow[] {
  const slots = new Map<string, CalendarAppointmentResponse[]>();
  for (const appointment of appointments) {
    const key = `${hourOf(appointment.bookingTime)}|${columnOf(appointment)}`;
    const cell = slots.get(key);
    if (cell) cell.push(appointment);
    else slots.set(key, [appointment]);
  }
  return hours.map((hour) => ({
    hour,
    cells: columnKeys.map((key) =>
      (slots.get(`${hour}|${key}`) ?? []).sort(
        (a, b) => a.bookingTime.localeCompare(b.bookingTime) || a.id - b.id,
      ),
    ),
  }));
}
