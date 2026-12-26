import { ownPicture } from '../pdf/images.ts';
import { safeFileName } from '../tools/format.ts';

/** Where shared files live. Pure, shared by the browser and the server. */
export const SHARE_BUCKET = 'documents';
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_FILES = 30;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** shares/<share>/<number>-<name>: the number keeps two files with the same name apart. */
export function sharePath(shareId: string, index: number, name: string): string {
  if (!UUID.test(shareId)) throw new Error('Not a share');
  return `shares/${shareId}/${index}-${safeFileName(name).slice(-120)}`;
}
/** Only a file directly in the folder of this very share. */
export const isSharePath = (shareId: string, path: string) => UUID.test(shareId) && path.startsWith(`shares/${shareId}/`) && /^[\w-][\w.-]*$/.test(path.slice(`shares/${shareId}/`.length));

/** The public address of an artwork's picture, asked for as a download with a readable name. */
export function pictureDownload(url: string | null | undefined, name: string, supabaseUrl?: string): string | null {
  const found = ownPicture(url, supabaseUrl);
  if (!found) return null;
  found.search = '';
  found.searchParams.set('download', name);
  return found.href;
}
export function pictureName(title: string, url: string): string {
  const ending = /\.(jpe?g|png|webp|gif|avif|tiff?)$/i.exec(new URL(url).pathname)?.[0].toLowerCase() ?? '.jpg';
  return `${title.replace(/[\s\\/:*?"<>|]+/g, ' ').trim().slice(0, 150) || 'Artwork'}${ending}`;
}
