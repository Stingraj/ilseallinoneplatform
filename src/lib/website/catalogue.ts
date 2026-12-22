import type { PublicArtwork } from './types';
import { slugify } from './mappers.ts';

/** The works page keeps its whole state in the address, so every view can be linked to and works without JavaScript. */
export type CatalogueSearch = {
  availability?: string;
  medium?: string;
  collection?: string;
  sort?: string;
  view?: string;
  q?: string;
};

export type FilterKey = 'availability' | 'medium' | 'collection';
export type Option = { value: string; label: string };

export const SORTS: Option[] = [
  { value: '', label: 'Featured' },
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'title', label: 'Title, A to Z' },
];

const KEYS = ['availability', 'medium', 'collection', 'sort', 'view', 'q'] as const;

/** Repeated parameters (?medium=a&medium=b) arrive as arrays; only the first is used. */
export function readSearch(raw: Record<string, string | string[] | undefined>): CatalogueSearch {
  const search: CatalogueSearch = {};
  for (const key of KEYS) {
    const value = Array.isArray(raw[key]) ? raw[key][0] : raw[key];
    if (value?.trim()) search[key] = value.trim();
  }
  return search;
}

export function catalogueHref(current: CatalogueSearch, change: Partial<CatalogueSearch> = {}): string {
  const next = { ...current, ...change };
  const params = new URLSearchParams();
  for (const key of KEYS) if (next[key]) params.set(key, next[key]);
  const query = params.toString();
  return query ? `/artworks?${query}` : '/artworks';
}

const groupOf = (artwork: PublicArtwork) => artwork.collection ?? artwork.series ?? '';

/** Choices for one filter, taken from the works themselves. "Oil on wood" and "oil on wood" count as one. */
export function filterOptions(artworks: PublicArtwork[], key: FilterKey): Option[] {
  const options = new Map<string, string>();
  for (const artwork of artworks) {
    const label = key === 'availability' ? artwork.availability : key === 'medium' ? (artwork.medium ?? '') : groupOf(artwork);
    const value = slugify(label);
    if (value && !options.has(value)) options.set(value, label.charAt(0).toUpperCase() + label.slice(1));
  }
  return [...options].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
}

export function selectArtworks(artworks: PublicArtwork[], search: CatalogueSearch): PublicArtwork[] {
  const query = search.q?.toLowerCase();
  const shown = artworks.filter((artwork) => {
    if (search.availability && slugify(artwork.availability) !== search.availability) return false;
    if (search.medium && slugify(artwork.medium ?? '') !== search.medium) return false;
    if (search.collection && slugify(groupOf(artwork)) !== search.collection) return false;
    if (query && ![artwork.title, artwork.medium, artwork.collection, artwork.series].some((v) => v?.toLowerCase().includes(query))) return false;
    return true;
  });
  // Works without a year go last in both directions. No sort keeps the archive's own (featured) order.
  if (search.sort === 'newest') return shown.sort((a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity) || a.title.localeCompare(b.title));
  if (search.sort === 'oldest') return shown.sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity) || a.title.localeCompare(b.title));
  if (search.sort === 'title') return shown.sort((a, b) => a.title.localeCompare(b.title));
  return shown;
}
