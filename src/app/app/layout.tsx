import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: { absolute: 'Ilse’s studio' },
  description: 'The studio on your phone.',
  manifest: '/app.webmanifest',
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: 'Studio', statusBarStyle: 'default' },
  icons: { icon: '/app-icons/icon-192.png', apple: '/app-icons/apple-touch-icon.png' },
  // A phone number in a message is linked by the app itself. Years and sizes are not phone numbers.
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { themeColor: '#ffffff', viewportFit: 'cover', width: 'device-width', initialScale: 1 };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh bg-white font-sans text-ink">{children}</div>;
}
