import type { Metadata } from 'next';
import Link from 'next/link';
import { ArtworkImage } from '@/components/site/artwork-image';
import { getCollections } from '@/lib/website/public-artwork-service';

export const metadata: Metadata = { title: 'Collections', description: 'Series and bodies of work.' };
export const revalidate = 300;

export default async function CollectionsPage() {
  const collections = await getCollections();
  return (
    <div className="px-5 pb-28 pt-8 sm:px-9 sm:pt-14">
      <h1 className="display-xl">Collections</h1>

      {collections.length === 0 ? (
        <p className="mt-8 max-w-lg">Collections will appear here as works are grouped into series.</p>
      ) : (
        <ul className="mt-14 grid gap-x-8 gap-y-16 sm:grid-cols-2 lg:grid-cols-3">
          {collections.map((collection, index) => (
            <li key={collection.slug}>
              <Link href={`/collections/${collection.slug}`} className="group block text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink">
                <div className="relative aspect-square">
                  <ArtworkImage
                    src={collection.cover?.imageUrl ?? null}
                    alt=""
                    sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                    eager={index < 3}
                    fit="contain"
                    className="transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                  />
                </div>
                <h2 className="mt-4 font-display text-[14px] uppercase tracking-normal group-hover:underline group-hover:underline-offset-4">{collection.name}</h2>
                <p className="mt-0.5 font-display text-[14px] text-stone">{collection.count} {collection.count === 1 ? 'work' : 'works'}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
