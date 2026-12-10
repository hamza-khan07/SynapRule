'use client';

import { Toaster as SonnerToaster } from 'sonner';
import { useTheme } from '@/lib/theme';

export { toast } from 'sonner';

export function Toaster() {
  const { resolvedTheme } = useTheme();
  return (
    <SonnerToaster
      position="bottom-right"
      theme={resolvedTheme}
      closeButton
      toastOptions={{
        classNames: {
          toast:
            'group !rounded-xl !border !border-border !bg-popover !text-popover-foreground !shadow-raised !font-sans !text-[13px] !gap-2.5',
          description: '!text-muted-foreground',
          closeButton: '!border-border !bg-popover !text-muted-foreground hover:!text-foreground',
          success: '[&_[data-icon]]:!text-success',
          error: '[&_[data-icon]]:!text-danger',
          warning: '[&_[data-icon]]:!text-warning',
          info: '[&_[data-icon]]:!text-info',
        },
      }}
    />
  );
}
