/**
 * Photographs prepared for the white pages: the same picture as in the archive, cropped to the work and with the grey
 * studio wall corrected to pure white. Keyed by the archive's file name, so a work whose photograph is replaced (or a
 * new work) simply shows its archive photograph until a prepared one is added here and in public/site/works.
 */
const PREPARED: Record<string, string> = {
  '0ec51eef-6d34-4364-90e5-35377685b87d': '/site/works/shovel.webp', // Shovel II
  '3ff5d85a-6a33-484b-8459-61ce1241e8b1': '/site/works/spy.webp', // Spy
  'e35c06c4-3cf2-435e-923e-723b3af64b82': '/site/works/sense.webp', // Sense
  'IM22_014_shimmer_p02r07': '/site/works/shimmer.webp', // Shimmer
  'IM22_013_sip_p02r06': '/site/works/sip.webp', // Sip
  'd4e75f63-2306-4347-a9d0-0f9686a08715': '/site/works/sort.webp', // Sort
  'IM22_011_support_p02r04': '/site/works/support.webp', // Support
  'b188e9ab-0e55-4646-bd94-0bc71fc89358': '/site/works/swift.webp', // Swift
  'IM22_009_solo_p02r02': '/site/works/solo.webp', // Solo
  '2778f342-0412-475b-90f1-8423e86fd9e8': '/site/works/surface.webp', // Surface
};

export function preparedPhotograph(imageUrl: string | null): string | null {
  const file = imageUrl?.split(/[?#]/)[0].split('/').pop()?.replace(/\.[a-z0-9]+$/i, '');
  return (file && Object.hasOwn(PREPARED, file) && PREPARED[file]) || null;
}
