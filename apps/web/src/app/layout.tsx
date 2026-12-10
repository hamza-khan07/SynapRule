import type { Metadata, Viewport } from 'next';
import { Instrument_Sans, JetBrains_Mono, Noto_Naskh_Arabic } from 'next/font/google';
import { Toaster } from '@/components/ui/toaster';
import { THEME_INIT_SCRIPT, ThemeProvider } from '@/lib/theme';
import './globals.css';

const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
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
  icons: { icon: '/icon.svg' },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F5F6FB' },
    { media: '(prefers-color-scheme: dark)', color: '#080B14' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${instrumentSans.variable} ${jetbrainsMono.variable} ${notoNaskh.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-background font-sans text-foreground">
        <ThemeProvider>
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
