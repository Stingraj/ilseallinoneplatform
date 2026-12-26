import type { Metadata } from 'next';
import Link from 'next/link';
import { ArtworkImage } from '@/components/site/artwork-image';
import { CharcoalFilter } from '@/components/site/drawings';
import { NewsletterForm } from '@/components/site/newsletter-form';
import { SITE } from '@/lib/site/config';
import { getFeaturedArtworks, getPublicLinks, getPublicProfile } from '@/lib/website/public-artwork-service';

export const revalidate = 300;
export const metadata: Metadata = { title: 'Links', description: `New works, exhibitions and ways to reach ${SITE.artistName}.`, alternates: { canonical: '/links' } };

const ALWAYS = [{ label: 'See the works', url: '/artworks' }, { label: 'Exhibitions', url: '/exhibitions' }, { label: 'Ask about a work', url: '/contact' }];

/** The one page behind the link in an Instagram profile: a single column, made for a phone. */
export default async function LinksPage() {
  const [profile, links, works] = await Promise.all([getPublicProfile(), getPublicLinks(), getFeaturedArtworks(3)]);
  const instagram = profile?.instagram?.replace(/^@/, '') || SITE.instagram;
  return (
    <div className="site min-h-[100svh]">
      <CharcoalFilter />
      <main id="main" className="mx-auto max-w-md px-6 pb-16 pt-12">
        <h1 aria-label={SITE.artistName} className="text-center">
          <span aria-hidden className="charcoal block font-hand text-[64px] font-bold leading-none">Ilse</span>
          <span aria-hidden className="-mt-3 block font-script text-[46px] leading-[1.25]">Murdock</span>
        </h1>
        {profile?.location && <p className="mt-1 text-center text-sm text-stone">{profile.location}</p>}

        {works.length > 0 && (
          <ul className="mt-9 grid grid-cols-3 gap-3">
            {works.map((work) => (
              <li key={work.id}><Link href={`/artworks/${work.slug}`} aria-label={work.title} className="relative block aspect-square"><ArtworkImage src={work.imageUrl} alt={work.title} sizes="140px" fit="contain" eager /></Link></li>
            ))}
          </ul>
        )}

        <ul className="mt-9 divide-y divide-ink/15 border-y border-ink/15 text-center">
          {[...links, ...ALWAYS].map(({ label, url }) => {
            const className = 'flex min-h-14 items-center justify-center px-2 py-3 font-display text-lg transition-colors hover:text-signal';
            return (
              <li key={`${label} ${url}`}>
                {url.startsWith('/') ? <Link href={url} className={className}>{label}</Link> : <a href={url} rel="noopener noreferrer" className={className}>{label}</a>}
              </li>
            );
          })}
        </ul>

        <section className="mt-12" aria-labelledby="news">
          <h2 id="news" className="charcoal font-hand text-2xl font-bold">News from the studio</h2>
          <p className="mb-3 mt-1 text-sm text-stone">New works and exhibitions, a few times a year.</p>
          <NewsletterForm />
        </section>
        <p className="mt-12 flex justify-center gap-6 text-sm">
          <a href={`https://instagram.com/${instagram}`} rel="noopener noreferrer" className="link-underline">Instagram</a>
          <Link href="/" className="link-underline">Website</Link>
        </p>
      </main>
    </div>
  );
}
