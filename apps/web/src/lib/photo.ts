import { t } from './text';

/** Shrinks a photo on the phone before sending, so that it uploads quickly on a slow connection. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(t('That file could not be read as a photo.'));
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(side, 800);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  // Keep the middle, which is where faces usually are.
  canvas
    .getContext('2d')!
    .drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(t('That photo could not be prepared.')))), 'image/jpeg', 0.85),
  );
}
