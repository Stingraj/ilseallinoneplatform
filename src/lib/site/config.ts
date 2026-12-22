/** Site identity. Biography and statement come from the archive's artist_profile row, not from here. */
export const SITE = {
  url: process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000',
  artistName: 'Ilse Sørensen Murdock',
  description: 'Paintings and works on paper by Ilse Sørensen Murdock.',
  contactEmail: 'ilsemurdock@yahoo.com',
  instagram: 'ilsesmurdock',
} as const;

/** The two words written beside the house in the header. */
export const HEADER_NAV = [
  { name: 'Works', href: '/artworks' },
  { name: 'About', href: '/about' },
];

/** Quieter pages, listed in the footer. */
export const FOOTER_NAV = [
  { name: 'Collections', href: '/collections' },
  { name: 'Exhibitions', href: '/exhibitions' },
  { name: 'Gallery Walk', href: '/gallery-walk' },
  { name: 'Contact', href: '/contact' },
];
