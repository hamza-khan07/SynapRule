import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * SynapRule mark: an "S" drawn as a neural path that breaks at its centre — the synaptic
 * cleft — with a single signal crossing the gap. A rule, evaluated across a synapse.
 */
export function LogoGlyph({ className, signal = 'hsl(226 100% 88%)' }: { className?: string; signal?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path d="M17 6.5H9.75a2.75 2.75 0 0 0 0 5.5H10.6" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M13.4 12h.85a2.75 2.75 0 0 1 0 5.5H7" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <circle cx="17" cy="6.5" r="2" fill="currentColor" />
      <circle cx="7" cy="17.5" r="2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.05" fill={signal} />
    </svg>
  );
}

const MARK_SIZES = {
  sm: 'h-7 w-7 rounded-[8px] [&_svg]:h-[17px] [&_svg]:w-[17px]',
  md: 'h-8 w-8 rounded-[9px] [&_svg]:h-[19px] [&_svg]:w-[19px]',
  lg: 'h-11 w-11 rounded-[12px] [&_svg]:h-[26px] [&_svg]:w-[26px]',
  xl: 'h-14 w-14 rounded-[15px] [&_svg]:h-[32px] [&_svg]:w-[32px]',
} as const;

export function LogoMark({ className, size = 'md' }: { className?: string; size?: keyof typeof MARK_SIZES }) {
  return (
    <span
      className={cn(
        'bg-brand-gradient relative flex shrink-0 items-center justify-center overflow-hidden text-white',
        'shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_0_0_1px_rgb(79_70_229/0.35),0_4px_12px_-4px_rgb(99_102_241/0.6)]',
        MARK_SIZES[size],
        className,
      )}
    >
      {/* top-left sheen */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_0%_0%,rgb(255_255_255/0.28),transparent_55%)]" />
      <LogoGlyph className="relative" />
    </span>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-semibold tracking-[-0.025em] text-foreground', className)} dir="ltr">
      SynapRule
    </span>
  );
}

/** Mark + wordmark, with an optional line underneath (workspace or tagline). */
export function BrandLockup({
  sub,
  size = 'md',
  className,
}: {
  sub?: React.ReactNode;
  size?: 'md' | 'lg';
  className?: string;
}) {
  return (
    <span className={cn('flex min-w-0 items-center gap-2.5', className)}>
      <LogoMark size={size === 'lg' ? 'lg' : 'md'} />
      <span className="min-w-0 leading-tight">
        <Wordmark className={size === 'lg' ? 'block text-xl' : 'block text-[15px]'} />
        {sub ? <span className="block truncate text-xs text-muted-foreground">{sub}</span> : null}
      </span>
    </span>
  );
}

/**
 * Decorative synapse field: policy nodes joined by decision paths, with signals in flight.
 * Purely ornamental (aria-hidden). Colours follow the brand tokens so it works in both themes.
 */
export function SynapseField({ className }: { className?: string }) {
  const nodes: Array<[number, number, number]> = [
    [40, 150, 3.5], [110, 70, 4.5], [150, 190, 3], [210, 120, 6], [270, 40, 3], [300, 200, 4],
    [350, 110, 3.5], [410, 60, 5], [430, 170, 3], [480, 120, 4], [520, 30, 2.5], [540, 210, 3],
  ];
  const links: Array<[number, number]> = [
    [0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [3, 5], [3, 6], [4, 7], [6, 7], [6, 8], [5, 8], [7, 9], [8, 9], [7, 10], [9, 11],
  ];
  const curve = (a: number, b: number) => {
    const [x1, y1] = nodes[a]!;
    const [x2, y2] = nodes[b]!;
    const mx = (x1 + x2) / 2;
    return `M${x1} ${y1} C${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
  };
  return (
    <svg viewBox="0 0 560 240" className={className} fill="none" aria-hidden="true" preserveAspectRatio="xMaxYMid slice">
      <defs>
        <linearGradient id="synapse-line" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="hsl(var(--brand))" stopOpacity="0.05" />
          <stop offset="0.5" stopColor="hsl(var(--brand))" stopOpacity="0.45" />
          <stop offset="1" stopColor="hsl(var(--brand-violet))" stopOpacity="0.55" />
        </linearGradient>
        <radialGradient id="synapse-node">
          <stop offset="0" stopColor="hsl(var(--brand-violet))" stopOpacity="0.9" />
          <stop offset="1" stopColor="hsl(var(--brand))" stopOpacity="0.5" />
        </radialGradient>
      </defs>
      {links.map(([a, b]) => (
        <path key={`${a}-${b}`} d={curve(a, b)} stroke="url(#synapse-line)" strokeWidth="1.25" />
      ))}
      {/* signals travelling along three paths */}
      {[[1, 3], [6, 7], [8, 9]].map(([a, b], i) => (
        <circle key={`s-${a}-${b}`} r="2.2" fill="hsl(var(--brand-violet))" className="motion-reduce:hidden">
          <animateMotion dur={`${4 + i * 1.3}s`} repeatCount="indefinite" path={curve(a!, b!)} begin={`${i * 0.9}s`} />
        </circle>
      ))}
      {nodes.map(([x, y, r], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={r * 2.6} fill="hsl(var(--brand))" opacity="0.07" />
          <circle cx={x} cy={y} r={r} fill="url(#synapse-node)" />
        </g>
      ))}
    </svg>
  );
}
