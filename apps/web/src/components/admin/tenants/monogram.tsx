import { cn } from '@/lib/utils';

/** Hues the monogram can take — the brand's indigo / violet / blue family. */
const HUES = [243, 262, 217, 278, 199, 232, 290];

function hueFor(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return HUES[hash % HUES.length]!;
}

/** Tenant initials on a stable, name-derived tint so each organization is recognizable at a glance. */
export function TenantMonogram({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  return (
    <span
      aria-hidden="true"
      style={{ ['--tile-h' as string]: hueFor(name) }}
      className={cn(
        'module-tile flex shrink-0 items-center justify-center font-semibold tracking-tight',
        size === 'md' ? 'h-8 w-8 rounded-lg text-xs' : 'h-11 w-11 rounded-xl text-sm',
      )}
    >
      {letters}
    </span>
  );
}
