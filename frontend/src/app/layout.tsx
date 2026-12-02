import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import Providers from './providers';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'NOVA — Next Generation Social Network',
  description: 'Connect, share, and discover communities in real-time on NOVA.',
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
