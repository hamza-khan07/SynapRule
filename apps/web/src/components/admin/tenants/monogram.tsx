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
      className={
        size === 'md'
          ? 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-xs font-semibold text-foreground/80'
          : 'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border bg-muted/60 text-sm font-semibold text-foreground/80'
      }
    >
      {letters}
    </span>
  );
}
