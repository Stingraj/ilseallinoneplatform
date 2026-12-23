import './globals.css';
import type { Metadata } from 'next';
import { Ballet, Bricolage_Grotesque, Cormorant_Garamond, Courier_Prime, Gaegu, Inter, Patrick_Hand } from 'next/font/google';
import { SITE } from '@/lib/site/config';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
// Public site: typewriter captions, charcoal handwriting and the engraved script of the name.
const type = Courier_Prime({ subsets: ['latin'], weight: ['400', '700'], style: ['normal', 'italic'], variable: '--font-type' });
const hand = Gaegu({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-hand', adjustFontFallback: false, preload: false });
// Gaegu has no "ø" (Sørensen); this hand supplies the letters it lacks. Gaegu's automatic
// Arial fallback is off, or it would be used first. Gaegu is a Korean font in some 90 files: preloading would fetch
// them all on every page, while the browser needs one or two.
const handExtra = Patrick_Hand({ subsets: ['latin'], weight: '400', variable: '--font-hand-extra', preload: false });
const script = Ballet({ subsets: ['latin'], variable: '--font-script' });
// Room titles and wall labels inside the 3D Gallery Walk.
const gallery = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['300', '400', '500'],
  style: ['normal', 'italic'],
  variable: '--font-gallery',
  preload: false,
});
const studio = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-studio' });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: SITE.artistName, template: `%s · ${SITE.artistName}` },
  description: SITE.description,
  openGraph: { title: SITE.artistName, description: SITE.description, type: 'website' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`light ${inter.variable} ${type.variable} ${hand.variable} ${handExtra.variable} ${script.variable} ${gallery.variable} ${studio.variable}`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
