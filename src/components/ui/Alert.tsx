import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { circleCheckIcon } from './icons/circle-check';
import { circleExclamationPointIcon } from './icons/circle-exclamation-point';
import { infoIcon } from './icons/info';
import { triangleExclamationPointIcon } from './icons/triangle-exclamation-point';

export type AlertTone = 'error' | 'success' | 'warning' | 'info';

const TONE_MAP: Record<AlertTone, { toneClass: string; extraClass: string; icon: string }> = {
  error: {
    toneClass: 'tone-danger',
    extraClass: 'alert-error',
    icon: circleExclamationPointIcon,
  },
  success: {
    toneClass: 'tone-success',
    extraClass: 'alert-success',
    icon: circleCheckIcon,
  },
  warning: {
    toneClass: 'tone-warning',
    extraClass: 'alert-warning',
    icon: triangleExclamationPointIcon,
  },
  info: {
    toneClass: 'tone-neutral',
    extraClass: 'alert-info',
    icon: infoIcon,
  },
};

interface AlertProps {
  tone: AlertTone;
  children: ReactNode;
  action?: ReactNode;
  dismissible?: boolean;
  onDismiss?: () => void;
  announce?: boolean;
  className?: string;
}

export function Alert({
  tone,
  children,
  action,
  dismissible = false,
  onDismiss,
  announce = true,
  className,
}: AlertProps) {
  const { toneClass, extraClass, icon } = TONE_MAP[tone];
  const role = announce ? (tone === 'error' || tone === 'warning' ? 'alert' : 'status') : undefined;

  return (
    <div
      role={role}
      className={['alert', extraClass, toneClass, 'animate-fadeIn', className]
        .filter(Boolean)
        .join(' ')}
    >
      <Icon icon={icon} className="size-4 shrink-0" />
      <div className="flex-1 leading-normal font-medium">{children}</div>
      {action ? <div className="shrink-0">{action}</div> : null}
      {dismissible && onDismiss ? (
        <button
          type="button"
          className="text-base font-bold opacity-60 hover:opacity-100 px-1 cursor-pointer"
          aria-label="Dismiss message"
          onClick={onDismiss}
        >
          &times;
        </button>
      ) : null}
    </div>
  );
}
