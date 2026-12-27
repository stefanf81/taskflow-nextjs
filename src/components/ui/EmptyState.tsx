import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { circleExclamationPointIcon } from './icons/circle-exclamation-point';
import { hourglassIcon } from './icons/hourglass';
import { inboxIcon } from './icons/inbox';

export type EmptyStateKind = 'loading' | 'empty' | 'error';

const KIND_ICON: Record<EmptyStateKind, string> = {
  loading: hourglassIcon,
  empty: inboxIcon,
  error: circleExclamationPointIcon,
};

interface EmptyStateProps {
  kind?: EmptyStateKind;
  title: string;
  description?: string;
  children?: ReactNode;
  className?: string;
}

export function EmptyState({
  kind = 'empty',
  title,
  description,
  children,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={[
        'flex flex-col items-center justify-center text-center py-12 px-4 rounded-2xl border border-dashed border-white/10',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Icon
        icon={KIND_ICON[kind]}
        className={kind === 'error' ? 'size-8 text-danger mb-3' : 'size-8 text-zinc-500 mb-3'}
      />
      <p
        className={
          kind === 'error'
            ? 'text-sm font-semibold text-danger mb-1'
            : 'text-sm font-semibold text-zinc-300 mb-1'
        }
      >
        {title}
      </p>
      {description ? <p className="text-xs text-zinc-500 max-w-md mb-4">{description}</p> : null}
      {children ? <div className="mt-3">{children}</div> : null}
    </div>
  );
}
