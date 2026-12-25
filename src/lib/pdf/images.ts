const MAX_BYTES = 15 * 1024 * 1024;

/** The address of a picture in this project's own public storage, or null. Nothing else is ever fetched or linked. */
export function ownPicture(url: string | null | undefined, supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL): URL | null {
  if (!url || !supabaseUrl) return null;
  try {
    const found = new URL(url);
    return found.origin === new URL(supabaseUrl).origin && found.pathname.startsWith('/storage/v1/object/public/') ? found : null;
  } catch { return null; }
}

/** A picture for a PDF. The PDF library draws JPEG and PNG only; anything else is left out. */
export async function pictureForPdf(url: string | null | undefined): Promise<string | null> {
  const found = ownPicture(url);
  if (!found) return null;
  try {
    const response = await fetch(found, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!response.ok || bytes.byteLength > MAX_BYTES) return null;
    const type = bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpeg' : bytes.subarray(1, 4).toString() === 'PNG' ? 'png' : null;
    return type && `data:image/${type};base64,${bytes.toString('base64')}`;
  } catch { return null; }
}
