/** Pictures on their way out of the browser: read, straightened and made small enough to send. */

export type Point = { x: number; y: number };
/** The corners of a painting in its photo, as shares of the width and height, from the top left clockwise. */
export type Corners = [Point, Point, Point, Point];

export const UNREADABLE = 'This photo cannot be opened. Use a JPG, PNG or WebP picture.';
/** Longest side in pixels. Enough for a full screen, and well below the 4 MB that the server takes. */
export const LONGEST = 2000;

export async function openPicture(file: Blob): Promise<HTMLImageElement> {
  // An object address keeps a large photo out of the page's memory. The browser turns it upright by itself.
  const url = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    image.src = url;
    await image.decode();
    return image;
  } catch { throw new Error(UNREADABLE); } finally { URL.revokeObjectURL(url); }
}

function draw(image: HTMLImageElement, longest: number): HTMLCanvasElement {
  const scale = Math.min(1, longest / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error(UNREADABLE);
  // A JPG has no see-through parts. Without this they would turn black.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** The eight numbers that place a point of the straight picture in the photo. */
export function perspective(corners: Corners): number[] {
  const [a, b, c, d] = corners;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dx3 = a.x - b.x + c.x - d.x;
  const dy1 = b.y - c.y, dy2 = d.y - c.y, dy3 = a.y - b.y + c.y - d.y;
  const base = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / base;
  const h = (dx1 * dy3 - dx3 * dy1) / base;
  return [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h];
}

/** Whether the corners go around clockwise without crossing. Anything else cannot be a painting. */
export function isFrame(corners: Corners): boolean {
  return corners.every((p, i) => {
    const q = corners[(i + 1) % 4], r = corners[(i + 2) % 4];
    return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) > 0.002;
  });
}

/** Cuts the painting out of a photo that was taken from an angle, and pulls it straight. */
export function straighten(source: ImageData, corners: Corners): ImageData {
  const at = corners.map((p) => ({ x: p.x * (source.width - 1), y: p.y * (source.height - 1) })) as Corners;
  const far = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);
  const width = Math.max(1, Math.round((far(at[0], at[1]) + far(at[3], at[2])) / 2));
  const height = Math.max(1, Math.round((far(at[0], at[3]) + far(at[1], at[2])) / 2));
  const [a, b, c, d, e, f, g, h] = perspective(at);
  const out = new ImageData(width, height);
  const from = source.data, to = out.data, row = source.width * 4;
  for (let y = 0, i = 0; y < height; y++) {
    const v = height > 1 ? y / (height - 1) : 0;
    for (let x = 0; x < width; x++, i += 4) {
      const u = width > 1 ? x / (width - 1) : 0;
      const w = g * u + h * v + 1;
      const px = Math.min(Math.max((a * u + b * v + c) / w, 0), source.width - 1.001);
      const py = Math.min(Math.max((d * u + e * v + f) / w, 0), source.height - 1.001);
      const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, p = y0 * row + x0 * 4;
      for (let k = 0; k < 3; k++) to[i + k] = (from[p + k] * (1 - fx) + from[p + 4 + k] * fx) * (1 - fy) + (from[p + row + k] * (1 - fx) + from[p + row + 4 + k] * fx) * fy;
      to[i + 3] = 255;
    }
  }
  return out;
}

/** The photo as a JPG that is quick to send, straightened first when corners are given. */
export async function preparePicture(file: Blob, options: { corners?: Corners | null; longest?: number; quality?: number } = {}): Promise<Blob> {
  const { corners, longest = LONGEST, quality = 0.85 } = options;
  const canvas = draw(await openPicture(file), longest);
  if (corners) {
    const context = canvas.getContext('2d')!;
    const flat = straighten(context.getImageData(0, 0, canvas.width, canvas.height), corners);
    canvas.width = flat.width;
    canvas.height = flat.height;
    context.putImageData(flat, 0, 0);
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  canvas.width = canvas.height = 0; // iPhones keep the memory of old canvases for a long time otherwise
  if (!blob) throw new Error(UNREADABLE);
  return blob;
}
