import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import Providers from './providers';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ||
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://nova-omega-sepia.vercel.app')
  ),
  title: 'NOVA — Next Generation Social Network',
  description: 'Connect, share, and discover communities in real-time on NOVA.',
  openGraph: {
    title: 'NOVA — Next Generation Social Network',
    description: 'Connect, share, and discover communities in real-time on NOVA.',
    siteName: 'NOVA',
    type: 'website',
    images: [{ url: '/nova-logo.jpg', alt: 'NOVA' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'NOVA — Next Generation Social Network',
    description: 'Connect, share, and discover communities in real-time on NOVA.',
    images: ['/nova-logo.jpg'],
  },
  icons: {
    icon: [
      { url: '/nova-icon.png', sizes: 'any', type: 'image/png' },
      { url: '/favicon.ico', sizes: 'any' },
    ],
    shortcut: '/nova-icon.png',
    apple: '/nova-icon.png',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="icon" href="/nova-icon.png" type="image/png" sizes="any" />
        <link rel="shortcut icon" href="/nova-icon.png" type="image/png" />
        <link rel="apple-touch-icon" href="/nova-icon.png" />
      </head>
      <body className={inter.className}>
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}
