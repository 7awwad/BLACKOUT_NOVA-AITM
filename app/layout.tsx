import type { Metadata, Viewport } from 'next';
import { display, text } from './fonts.ts';
import './globals.css';

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://blackout-event.vercel.app';
const DESCRIPTION = 'A live team game for college events: mini games, a power cut, a QR hunt across campus and one winning phone call.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'BLACKOUT: play, hunt, make the call', template: '%s · BLACKOUT' },
  description: DESCRIPTION,
  applicationName: 'BLACKOUT Event',
  authors: [{ name: 'Mohammed Jawwad', url: 'https://github.com/7awwad' }],
  creator: 'Mohammed Jawwad',
  icons: { icon: '/favicon.svg', apple: '/apple-icon' },
  openGraph: { type: 'website', siteName: 'BLACKOUT Event', title: 'BLACKOUT: lights out, first call wins', description: DESCRIPTION, url: '/' },
  twitter: { card: 'summary_large_image', title: 'BLACKOUT: lights out, first call wins', description: DESCRIPTION },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { themeColor: '#0d141c', width: 'device-width', initialScale: 1, colorScheme: 'dark' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>{children}</body>
    </html>
  );
}
