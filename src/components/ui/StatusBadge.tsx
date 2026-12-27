import type { ReactNode } from 'react';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'neutral' | 'alarm';

const TONE_CLASS: Record<BadgeTone, string> = {
  success: 'tone-success',
  warning: 'tone-warning',
  danger: 'tone-danger',
  neutral: 'tone-neutral',
  alarm: 'alarm',
};

export function toneForAppointmentStatus(status: string | undefined): BadgeTone {
  switch (status?.toUpperCase()) {
    case 'APPROVED':
    case 'COMPLETED':
      return 'success';
    case 'PENDING':
      return 'warning';
    case 'DENIED':
    case 'CANCELLED':
      return 'danger';
    default:
      return 'neutral';
  }
}

interface StatusBadgeProps {
  tone: BadgeTone;
  children: ReactNode;
  className?: string;
}

export function StatusBadge({ tone, children, className }: StatusBadgeProps) {
  return (
    <span className={['status-badge', TONE_CLASS[tone], className].filter(Boolean).join(' ')}>
      {children}
    </span>
  );
}
