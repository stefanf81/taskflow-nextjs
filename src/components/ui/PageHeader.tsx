import type { ReactNode } from 'react';
import { Icon } from './Icon';

interface PageHeaderProps {
  icon: string;
  title: string;
  subtitle?: string;
  children?: ReactNode;
}

export function PageHeader({ icon, title, subtitle, children }: PageHeaderProps) {
  return (
    <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 mb-8 border-b border-white/10">
      <div className="flex items-start gap-3">
        <Icon icon={icon} className="size-7 text-accent mt-0.5 shrink-0" />
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white uppercase">
            {title}
          </h1>
          {subtitle ? <p className="text-xs sm:text-sm text-zinc-400 mt-1">{subtitle}</p> : null}
        </div>
      </div>
      {children ? (
        <div className="flex flex-wrap items-center gap-3 shrink-0">{children}</div>
      ) : null}
    </header>
  );
}
