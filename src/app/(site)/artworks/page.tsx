import type { Metadata } from 'next';
import Link from 'next/link';
import { ArtworkCard } from '@/components/site/artwork-card';
import { FilterMenu } from '@/components/site/filter-menu';
import { catalogueHref, filterOptions, readSearch, selectArtworks, SORTS, type FilterKey } from '@/lib/website/catalogue';
import { getPublicArtworks } from '@/lib/website/public-artwork-service';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Works', description: 'Paintings and works on paper, with availability.' };
export const revalidate = 300;

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'availability', label: 'Availability' },
  { key: 'medium', label: 'Medium' },
  { key: 'collection', label: 'Collection' },
];

function GridIcon({ cells }: { cells: 2 | 3 }) {
  const size = 16 / cells;
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor">
      {Array.from({ length: cells * cells }, (_, i) => (
        <rect key={i} x={(i % cells) * size + 0.6} y={Math.floor(i / cells) * size + 0.6} width={size - 1.4} height={size - 1.4} />
      ))}
    </svg>
  );
}

export default async function ArtworksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = readSearch(await searchParams);
  const { artworks, error } = await getPublicArtworks();
  const shown = selectArtworks(artworks, search);
  const large = search.view === 'large';
  const filtered = Boolean(search.availability || search.medium || search.collection || search.q);
  const sort = SORTS.find((option) => option.value === (search.sort ?? '')) ?? SORTS[0];

  return (
    <div className="px-5 pb-24 pt-2 sm:px-9">
      <h1 className="sr-only">Works</h1>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-8 text-[14px] sm:mb-10">
        <div className="flex flex-wrap items-center gap-x-6">
          {FILTERS.map(({ key, label }) => {
            const options = filterOptions(artworks, key);
            if (options.length === 0) return null;
            return (
              <FilterMenu
                key={key}
                label={label}
                current={options.find((option) => option.value === search[key])?.label}
                items={[
                  { label: 'All', href: catalogueHref(search, { [key]: undefined }), active: !search[key] },
                  ...options.map((option) => ({
                    label: option.label,
                    href: catalogueHref(search, { [key]: option.value }),
                    active: search[key] === option.value,
                  })),
                ]}
              />
            );
          })}
          {filtered && (
            <Link href={catalogueHref({ sort: search.sort, view: search.view })} scroll={false} className="flex h-11 items-center underline underline-offset-4">
              Clear
            </Link>
          )}
        </div>
        {!error && (
          <div className="flex items-center gap-x-6">
            <p aria-live="polite" className="text-stone">{shown.length} {shown.length === 1 ? 'item' : 'items'}</p>
            <FilterMenu
              label="Sort"
              align="right"
              current={sort.value ? sort.label : undefined}
              items={SORTS.map((option) => ({ label: option.label, href: catalogueHref(search, { sort: option.value }), active: option === sort }))}
            />
            <div className="flex">
              {([['', 'Small images', 3], ['large', 'Large images', 2]] as const).map(([view, label, cells]) => (
                <Link
                  key={label}
                  href={catalogueHref(search, { view })}
                  scroll={false}
                  aria-label={label}
                  aria-current={large === Boolean(view) ? 'true' : undefined}
                  className={cn('flex h-11 w-8 items-center justify-center hover:text-ink', large === Boolean(view) ? 'text-ink' : 'text-ink/35')}
                >
                  <GridIcon cells={cells} />
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      {error ? (
        <p role="alert" className="py-24 text-center font-display">The works could not be loaded just now. Please try again shortly.</p>
      ) : shown.length === 0 ? (
        <div className="py-24 text-center font-display">
          <p>{artworks.length === 0 ? 'New works are being added. Please check back soon.' : 'No works match these filters.'}</p>
          {filtered && <Link href="/artworks" className="mt-4 inline-block py-2 underline underline-offset-4">See all works</Link>}
        </div>
      ) : (
        <ul className={cn('grid gap-x-4 gap-y-12 sm:gap-x-8 sm:gap-y-16', large ? 'sm:grid-cols-2' : 'grid-cols-2 lg:grid-cols-4')}>
          {shown.map((artwork, index) => (
            <li key={artwork.id}>
              <ArtworkCard artwork={artwork} eager={index < 4} sizes={large ? '(min-width: 640px) 50vw, 100vw' : '(min-width: 1024px) 25vw, 50vw'} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
