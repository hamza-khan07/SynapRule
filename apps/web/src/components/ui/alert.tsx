import * as React from 'react';
import { cn } from '@/lib/utils';

export type AlertVariant = 'default' | 'destructive' | 'warning' | 'info' | 'success';

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
}

const ALERT_CLASSES: Record<AlertVariant, string> = {
  default: 'border-border bg-card text-foreground',
  destructive: 'border-danger/25 bg-danger-soft text-[hsl(0_60%_30%)] [&_svg]:text-danger',
  warning: 'border-warning/25 bg-warning-soft text-[hsl(30_70%_22%)] [&_svg]:text-warning',
  info: 'border-info/20 bg-info-soft text-[hsl(230_50%_28%)] [&_svg]:text-info',
  success: 'border-success/20 bg-success-soft text-[hsl(152_55%_20%)] [&_svg]:text-success',
};

export const Alert = React.forwardRef<HTMLDivElement, AlertProps>(
  ({ className, variant = 'default', ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'relative flex w-full items-start gap-3 rounded-lg border px-4 py-3 text-[13px] leading-5',
        ALERT_CLASSES[variant],
        className,
      )}
      {...props}
    />
  ),
);
Alert.displayName = 'Alert';
