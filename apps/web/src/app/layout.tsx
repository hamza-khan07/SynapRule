import type { Metadata } from 'next';
import { IBM_Plex_Mono, IBM_Plex_Sans, Noto_Naskh_Arabic } from 'next/font/google';
import { Toaster } from '@/components/ui/toaster';
import './globals.css';

const plexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
  display: 'swap',
});

// Urdu script (Nastaliq-compatible Naskh) for Urdu answers and translated coaching screens.
const notoNaskh = Noto_Naskh_Arabic({
  subsets: ['arabic'],
  weight: ['400', '500', '600'],
  variable: '--font-urdu',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'SynapRule — Compliance & Policy Coaching',
  description: 'Multi-tenant AI-assisted compliance and policy-adherence coaching platform.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${plexSans.variable} ${plexMono.variable} ${notoNaskh.variable}`}>
      <body className="min-h-dvh bg-background font-sans text-foreground">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
