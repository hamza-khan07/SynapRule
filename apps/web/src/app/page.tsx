'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LogoMark } from '@/components/shell/logo';
import { apiClient } from '@/lib/api-client';
import { getDefaultRouteForRole } from '@/lib/navigation';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    apiClient.auth
      .me()
      .then((me) => {
        if (!active) return;
        router.replace(getDefaultRouteForRole(me.user.role, me.allowedMenus));
      })
      .catch(() => {
        if (!active) return;
        router.replace('/login');
      });

    return () => {
      active = false;
    };
  }, [router]);

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="flex items-center gap-3 text-sm text-muted-foreground" role="status">
        <LogoMark size="sm" className="animate-pulse" />
        <span>Loading your workspace…</span>
      </div>
    </main>
  );
}
