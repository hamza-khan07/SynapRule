import { cn } from '@/lib/utils';

/**
 * SynapRule mark: three policy nodes joined by a decision path — a rule evaluated across a synapse.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]',
        className,
      )}
    >
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" aria-hidden="true">
        <path
          d="M6 7.5h6.5a3 3 0 0 1 0 6H11a3 3 0 0 0 0 6h7"
          stroke="white"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <circle cx="6" cy="7.5" r="2.2" fill="hsl(230 90% 72%)" />
        <circle cx="18" cy="19.5" r="2.2" fill="white" />
        <circle cx="16.2" cy="4.6" r="1.4" fill="hsl(230 90% 72%)" opacity="0.7" />
      </svg>
    </span>
  );
}
