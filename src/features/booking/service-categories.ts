import type { SegmentedOption } from '@/components/ui/SegmentedControl';

export const ALL_CATEGORIES = 'all';

const KNOWN_CATEGORIES: readonly SegmentedOption<string>[] = [
  { value: 'hair', label: 'Hair' },
  { value: 'beard', label: 'Beards' },
  { value: 'combo', label: 'Combos' },
];

export function categoryKey(category: string): string {
  return category.trim().toLowerCase();
}

export function categoryOptions(
  services: readonly { category: string }[],
): readonly SegmentedOption<string>[] {
  const all = { value: ALL_CATEGORIES, label: 'All' };
  if (services.length === 0) return [all, ...KNOWN_CATEGORIES];

  const used = new Map<string, string>();
  for (const { category } of services) {
    const key = categoryKey(category);
    if (key && key !== ALL_CATEGORIES && !used.has(key)) used.set(key, category.trim());
  }
  const known = KNOWN_CATEGORIES.filter((option) => used.has(option.value));
  const others = [...used]
    .filter(([key]) => !known.some((option) => option.value === key))
    .map(([value, typed]) => ({ value, label: typed.charAt(0).toUpperCase() + typed.slice(1) }));
  return [all, ...known, ...others];
}
