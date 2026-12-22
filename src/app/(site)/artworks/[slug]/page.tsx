import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArtworkCard, AvailabilityLabel } from '@/components/site/artwork-card';
import { ArtworkLightbox } from '@/components/site/lightbox';
import { EnquiryForm } from '@/components/site/enquiry-form';
import { TrackView } from '@/components/site/track-view';
import { SITE } from '@/lib/site/config';
import { slugify } from '@/lib/website/mappers';
import { getArtworkBySlug, getPublicArtworks, getRelatedArtworks } from '@/lib/website/public-artwork-service';

export const revalidate = 300;

export async function generateStaticParams() {
  const { artworks } = await getPublicArtworks();
  return artworks.slice(0, 100).map((artwork) => ({ slug: artwork.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const artwork = await getArtworkBySlug((await params).slug);
  if (!artwork) return { title: 'Work not found' };
  const description = [artwork.medium, artwork.dimensions, artwork.year].filter(Boolean).join(', ');
  return {
    title: artwork.title,
    description: description || undefined,
    alternates: { canonical: `/artworks/${artwork.slug}` },
    openGraph: { title: artwork.title, description, images: artwork.imageUrl ? [{ url: artwork.imageUrl }] : undefined },
  };
}

export default async function ArtworkPage({ params }: { params: Promise<{ slug: string }> }) {
  const artwork = await getArtworkBySlug((await params).slug);
  if (!artwork) notFound();
  const related = await getRelatedArtworks(artwork);
  const group = artwork.collection ?? artwork.series;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'VisualArtwork',
    name: artwork.title,
    creator: { '@type': 'Person', name: SITE.artistName },
    artMedium: artwork.medium ?? undefined,
    dateCreated: artwork.year ? String(artwork.year) : undefined,
    image: artwork.imageUrl ?? undefined,
    url: `${SITE.url}/artworks/${artwork.slug}`,
  };

  const facts: [string, string | null][] = [
    ['Medium', artwork.medium],
    ['Dimensions', artwork.dimensions],
    ['Year', artwork.year ? String(artwork.year) : null],
    ['Series', group],
  ];

  return (
    <article className="pb-24 pt-2">
      <TrackView event="artwork_view" artworkId={artwork.id} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />

      <div className="grid gap-10 px-5 sm:px-9 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-7">
          <div className="relative h-[62svh] lg:sticky lg:top-[84px] lg:h-[calc(100svh-120px)]">
            <ArtworkLightbox src={artwork.imageUrl} alt={artwork.title} />
          </div>
        </div>

        <div className="lg:col-span-5 lg:max-w-md lg:py-10">
          <nav aria-label="Breadcrumb" className="eyebrow">
            <Link href="/artworks" className="hover:text-ink hover:underline">Works</Link>
            {group && (
              <>
                {' / '}
                <Link href={`/collections/${slugify(group)}`} className="hover:text-ink hover:underline">{group}</Link>
              </>
            )}
          </nav>
          <h1 className="mt-5 font-display text-2xl uppercase leading-tight tracking-normal sm:text-[28px]">{artwork.title}</h1>
          <p className="mt-2 font-display text-lg font-bold uppercase"><AvailabilityLabel artwork={artwork} /></p>

          {facts.some(([, value]) => value) && (
            <dl className="mt-8 divide-y divide-ink/10 border-y border-ink/10 text-sm">
              {facts.filter(([, value]) => value).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-6 py-3">
                  <dt className="text-stone">{label}</dt>
                  <dd className="text-right">{value}</dd>
                </div>
              ))}
            </dl>
          )}

          {artwork.description && (
            <div className="mt-8 space-y-4 text-[15px] leading-7">
              {artwork.description.split(/\n\s*\n/).map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
            </div>
          )}

          <div id="enquire" className="mt-14">
            <h2 className="display-lg mb-8">{artwork.availability === 'Sold' ? 'Ask about similar works' : 'Ask about this work'}</h2>
            <EnquiryForm artwork={{ id: artwork.id, title: artwork.title }} sourcePage={`/artworks/${artwork.slug}`} compact />
          </div>
        </div>
      </div>

      {related.length > 0 && (
        <section className="mt-28 px-5 sm:px-9" aria-labelledby="related">
          <h2 id="related" className="display-lg mb-10 text-center">{group && related.every((item) => (item.collection ?? item.series) === group) ? `More from ${group}` : 'More works'}</h2>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-12 sm:gap-x-8 lg:grid-cols-4">
            {related.map((item) => (
              <li key={item.id}>
                <ArtworkCard artwork={item} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
