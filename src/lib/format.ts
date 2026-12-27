import { formatUsd } from '@taskflow/domain';

const AMOUNT = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const DATE_TIME = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'medium' });

export { formatUsd };

/** `1234.5` -> `1,234.50`; '' for a missing value. */
export function formatAmount(amount: number | null | undefined): string {
  return amount == null || Number.isNaN(amount) ? '' : AMOUNT.format(amount);
}

/** ISO date-time -> `Jan 5, 2026, 9:03:01 AM`; '' for a missing or invalid value. */
export function formatDateTime(value: string | number | Date | null | undefined): string {
  if (value == null || value === '') return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : DATE_TIME.format(date);
}
