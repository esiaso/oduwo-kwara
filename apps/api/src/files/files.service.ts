import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import type { Actor } from '../common/actor.js';
import { ENV, type Env } from '../common/env.js';
import type { Tx } from '../common/prisma.service.js';

const SIZES = { full: 640, thumb: 128 } as const;
export type PhotoSize = keyof typeof SIZES;

/** Keeps files in a private folder. Swap this class to use cloud storage. */
@Injectable()
export class FilesService {
  private readonly root: string;

  constructor(@Inject(ENV) env: Env) {
    this.root = resolve(env.storageDir);
  }

  /**
   * Redraws the photo at two small sizes. This keeps pages light on slow
   * connections and removes hidden details such as where it was taken.
   */
  async savePhoto(tx: Tx, actor: Actor, upload: Buffer): Promise<string> {
    let images: Record<PhotoSize, Buffer>;
    try {
      const source = sharp(upload, { limitInputPixels: 50_000_000 }).rotate();
      const draw = (size: PhotoSize) =>
        source.clone().resize(SIZES[size], SIZES[size], { fit: 'cover' }).webp({ quality: 78 }).toBuffer();
      images = { full: await draw('full'), thumb: await draw('thumb') };
    } catch {
      throw new BadRequestException('That file could not be read as a photo. Use a JPG, PNG or WebP picture');
    }
    const storageKey = randomUUID();
    await mkdir(this.root, { recursive: true });
    for (const size of ['full', 'thumb'] as const) {
      await writeFile(this.path(storageKey, size), images[size], { mode: 0o600 });
    }
    const file = await tx.storedFile.create({
      data: {
        storageKey,
        mimeType: 'image/webp',
        sizeBytes: images.full.length + images.thumb.length,
        sensitivity: 'PHOTO',
        uploadedById: actor.userId,
      },
    });
    return file.id;
  }

  /**
   * Keeps a receipt or other proof. Pictures are redrawn, which makes them
   * smaller and removes anything hidden inside. PDF files are kept as they are.
   */
  async saveDocument(tx: Tx, actor: Actor, upload: Buffer, sensitivity: string): Promise<string> {
    const isPdf = upload.subarray(0, 5).toString('latin1') === '%PDF-';
    let content = upload;
    if (!isPdf) {
      try {
        content = await sharp(upload, { limitInputPixels: 50_000_000 })
          .rotate()
          .resize(1800, 1800, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 })
          .toBuffer();
      } catch {
        throw new BadRequestException('That file could not be read. Use a photo or a PDF');
      }
    }
    const storageKey = randomUUID();
    await mkdir(this.root, { recursive: true });
    await writeFile(this.documentPath(storageKey), content, { mode: 0o600 });
    const file = await tx.storedFile.create({
      data: {
        storageKey,
        mimeType: isPdf ? 'application/pdf' : 'image/webp',
        sizeBytes: content.length,
        sensitivity,
        uploadedById: actor.userId,
      },
    });
    return file.id;
  }

  openDocument(storageKey: string) {
    return createReadStream(this.documentPath(storageKey));
  }

  open(storageKey: string, size: PhotoSize) {
    return createReadStream(this.path(storageKey, size));
  }

  async remove(storageKey: string) {
    for (const size of ['full', 'thumb'] as const) await unlink(this.path(storageKey, size)).catch(() => {});
  }

  private documentPath(storageKey: string) {
    return join(this.root, `${storageKey}-document`);
  }

  private path(storageKey: string, size: PhotoSize) {
    return join(this.root, `${storageKey}-${size}.webp`);
  }
}
