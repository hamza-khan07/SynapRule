import * as React from 'react';
import { cn } from '@/lib/utils';

export type AlertVariant = 'default' | 'destructive' | 'warning';

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
}

const ALERT_CLASSES: Record<AlertVariant, string> = {
  default: 'border-border bg-card text-foreground',
  destructive: 'border-destructive/60 bg-destructive/10 text-destructive',
  warning: 'border-amber-600/60 bg-amber-50 text-amber-950',
};

export const Alert = React.forwardRef<HTMLDivElement, AlertProps>(
  ({ className, variant = 'default', ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'relative flex w-full items-start gap-3 rounded-lg border p-4 text-sm',
        ALERT_CLASSES[variant],
        className,
      )}
      {...props}
    />
  ),
);
Alert.displayName = 'Alert';
