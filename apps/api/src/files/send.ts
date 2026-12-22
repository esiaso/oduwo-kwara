import type { Readable } from 'node:stream';
import { BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';

/** Takes one photo or PDF of up to 8 MB from a form. */
export const documentUpload = (field: string) =>
  FileInterceptor(field, { limits: { fileSize: 8 * 1024 * 1024, files: 1 } });

export function requireUpload(file: Express.Multer.File | undefined, what: string): Buffer {
  if (!file) throw new BadRequestException(`Choose a photo or PDF of the ${what}`);
  return file.buffer;
}

export function sendDocument(res: Response, file: { mimeType: string; stream: Readable }, name: string) {
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Cache-Control', 'private, no-store');
  // A PDF from outside is downloaded, never opened inside this site.
  if (file.mimeType === 'application/pdf') res.setHeader('Content-Disposition', `attachment; filename="${name}.pdf"`);
  file.stream.on('error', () => res.headersSent || res.status(404).end()).pipe(res);
}
