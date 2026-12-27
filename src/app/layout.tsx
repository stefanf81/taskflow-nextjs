import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AppProviders } from '@/components/providers';
import './globals.css';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://taskflow.local';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'TaskFlow — Premium Barber Booking',
    template: '%s — TaskFlow',
  },
  description:
    'Book classic cuts, modern fades, hot towel shaves and beard sculpture at TaskFlow — a premium barber scheduler with real-time availability.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    siteName: 'TaskFlow',
    title: 'TaskFlow — Premium Barber Booking',
    description:
      'Premium classic cuts, modern fades and hot towel shaves with absolute scheduling precision.',
    url: '/',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'TaskFlow — Premium Barber Booking',
    description:
      'Premium classic cuts, modern fades and hot towel shaves with absolute scheduling precision.',
  },
  icons: {
    icon: '/favicon.ico',
  },
};

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#090d16',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-faint-barber text-zinc-100 font-sans antialiased">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
