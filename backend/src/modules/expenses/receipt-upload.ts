import { BadRequestException, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { compressPhoto } from '../pickup-requests/image-upload';

/**
 * A vendor's bill: either photographed at the counter or saved as a PDF from their email, so
 * both are accepted. In memory because it goes straight to S3. Capped at 30 MB, the same as
 * pickup photos: a full-resolution phone shot runs 12-25 MB and refusing it leaves the admin with
 * nothing to attach. Images are shrunk before they are stored (see compressUpload).
 *
 * SVG is deliberately not allowed even though it is an image: it can carry script, and a
 * presigned URL serves the file back verbatim to whoever opens it.
 */
export const ReceiptUpload = () =>
  UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 30 * 1024 * 1024 },
      fileFilter: (_req, file, callback) => {
        if (
          !/^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/.test(
            file.mimetype,
          )
        ) {
          callback(
            new BadRequestException('Upload a JPEG, PNG, WebP, HEIC or PDF'),
            false,
          );
          return;
        }
        callback(null, true);
      },
    }),
  );

export function requireReceipt(
  file?: Express.Multer.File,
): Express.Multer.File {
  if (!file) throw new BadRequestException('No file was uploaded');
  return file;
}

export interface UploadedDocument {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
}

/**
 * What gets stored for an uploaded bill or payment photo: images are turned upright, scaled to
 * 2000 px on the long edge and re-encoded as JPEG (a 12 MB shot becomes a few hundred KB); a PDF
 * is kept byte for byte. The name follows the new format so the download opens as a JPEG.
 */
export async function compressUpload(
  file: UploadedDocument,
): Promise<UploadedDocument> {
  if (!file.mimetype.startsWith('image/')) return file;
  const stored = await compressPhoto(file);
  const base = file.originalname.replace(/\.[^.]+$/, '') || 'photo';
  return {
    buffer: stored.buffer,
    mimetype: stored.mimetype,
    originalname: `${base}.${stored.extension}`,
  };
}
