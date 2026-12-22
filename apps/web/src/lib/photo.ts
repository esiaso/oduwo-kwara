import { t } from './text';

async function read(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error(t('That file could not be read as a photo.'));
  }
}

function draw(bitmap: ImageBitmap, from: { x: number; y: number; width: number; height: number }, scale: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(from.width * scale);
  canvas.height = Math.round(from.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, from.x, from.y, from.width, from.height, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(t('That photo could not be prepared.')))), 'image/jpeg', 0.85),
  );
}

/** Shrinks a photo on the phone before sending, so that it uploads quickly on a slow connection. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const bitmap = await read(file);
  const side = Math.min(bitmap.width, bitmap.height);
  // Keep the middle, which is where faces usually are.
  const middle = { x: (bitmap.width - side) / 2, y: (bitmap.height - side) / 2, width: side, height: side };
  return draw(bitmap, middle, Math.min(1, 800 / side));
}

/** Adds a photo or PDF to a form, made small enough for a slow connection. */
export async function documentForm(field: string, file: File, values: Record<string, string> = {}): Promise<FormData> {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.append(key, value);
  form.append(field, await shrinkReceipt(file), file.type === 'application/pdf' ? `${field}.pdf` : `${field}.jpg`);
  return form;
}

/** Shrinks a photo of a receipt, keeping all of it. A PDF is sent as it is. */
async function shrinkReceipt(file: File): Promise<Blob> {
  if (file.type === 'application/pdf') return file;
  const bitmap = await read(file);
  const { width, height } = bitmap;
  return draw(bitmap, { x: 0, y: 0, width, height }, Math.min(1, 1800 / Math.max(width, height)));
}
