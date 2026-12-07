import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SynapRule — Compliance & Policy Coaching',
  description: 'Multi-tenant AI-assisted compliance and policy-adherence coaching platform.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-background text-foreground">{children}</body>
    </html>
  );
}
