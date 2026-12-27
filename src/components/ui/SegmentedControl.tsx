'use client';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  badge?: number;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={[
        'inline-flex flex-wrap gap-1 p-1 rounded-xl bg-page border border-white/10',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={
              active
                ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-accent text-on-accent transition-colors cursor-pointer'
                : 'px-3 py-1.5 rounded-lg text-xs font-semibold text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer'
            }
          >
            <span>{opt.label}</span>
            {opt.badge !== undefined ? (
              <span
                className={
                  active
                    ? 'ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] bg-page/20 text-on-accent'
                    : 'ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] bg-white/10 text-zinc-300'
                }
              >
                {opt.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
