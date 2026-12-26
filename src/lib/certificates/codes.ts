import { randomBytes } from 'node:crypto';

/** Printed on a certificate and in its QR code: 96 random bits, so that nobody can guess another one. */
export const createVerifyCode = () => randomBytes(12).toString('base64url');
export const isVerifyCode = (code: unknown): code is string => typeof code === 'string' && /^[A-Za-z0-9_-]{16}$/.test(code);

/** What a certificate says about the work, as it was on the day of issue. Later changes in the archive do not touch it. */
export interface CertificateDetails { artist: string; title: string; year: string | null; medium: string | null; dimensions: string | null; signature: string | null; edition: string | null; inventoryNumber: string | null; imageUrl: string | null }

const clean = (value: unknown): string | null => String(value ?? '').trim() || null;

export function certificateDetails(artwork: Record<string, unknown>, artist: string): CertificateDetails {
  const number = clean(artwork.edition_number);
  const size = clean(artwork.edition_size);
  return {
    artist: artist.trim(), title: clean(artwork.title) ?? 'Untitled', year: clean(artwork.year), medium: clean(artwork.medium), dimensions: clean(artwork.dimensions), signature: clean(artwork.signature),
    edition: number && size ? `${number} / ${size}` : number ?? (size && `Edition of ${size}`), inventoryNumber: clean(artwork.inventory_number), imageUrl: clean(artwork.image_url),
  };
}

/** What anybody with the code may see: never the name of the owner, a price or a place. */
export function publicDetails(details: Partial<CertificateDetails> | null) {
  const { artist, title, year, medium, dimensions, edition, imageUrl } = details ?? {};
  return { artist: clean(artist), title: clean(title), year: clean(year), medium: clean(medium), dimensions: clean(dimensions), edition: clean(edition), imageUrl: clean(imageUrl) };
}
