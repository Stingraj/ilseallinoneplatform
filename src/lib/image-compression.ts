import { preparePicture } from './picture';

/** Resizes a picture in the browser and turns it into a JPG. */
export async function compressImage(file: File, maxWidth = 1600, maxHeight = 1600, quality = 0.8): Promise<File> {
  const blob = await preparePicture(file, { longest: Math.min(maxWidth, maxHeight), quality });
  return new File([blob], `${file.name.replace(/\.[^.]*$/, '') || 'photo'}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
}
