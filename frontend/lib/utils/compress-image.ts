/** Long edge after compressing: an ID card's small print and a shipping label stay legible. */
export const MAX_IMAGE_EDGE_PX = 2000;
const JPEG_QUALITY = 0.8;

/** Matches the server's per-photo limit: what is sent uncompressed must still fit under it. */
export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

/** The size a photo is scaled to so its long edge is at most `maxEdge`, never enlarged. */
export function fitWithin(width: number, height: number, maxEdge = MAX_IMAGE_EDGE_PX) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * Above this a photo is certainly wider than MAX_IMAGE_EDGE_PX (a 15 MB JPEG is 12 MP or more), so
 * it is decoded already scaled down rather than at full size first.
 */
const DECODE_SCALED_ABOVE_BYTES = 15 * 1024 * 1024;

type Decode = (file: File, options: ImageBitmapOptions) => Promise<ImageBitmap>;

/**
 * Decodes a photo for shrinking, or returns null when the browser cannot.
 *
 * A 108 or 200 MP camera shot (30-40 MB) needs 400-800 MB of memory to decode at full size, which
 * a phone browser refuses: the photo then went up unshrunk, over the upload limit, and the
 * partner was told to retake it at a lower resolution. Asking for it decoded at
 * MAX_IMAGE_EDGE_PX wide lets the browser scale while it decodes, in a fraction of the memory.
 * A portrait photo comes out taller than MAX_IMAGE_EDGE_PX this way; fitWithin trims that after.
 *
 * Exported with `decode` injectable for the tests: jsdom has no image decoder.
 */
export async function decodeForCompression(
  file: File,
  decode: Decode = (f, options) => createImageBitmap(f, options),
): Promise<ImageBitmap | null> {
  const fullSize: ImageBitmapOptions = { imageOrientation: "from-image" };
  const scaled: ImageBitmapOptions = {
    imageOrientation: "from-image",
    resizeWidth: MAX_IMAGE_EDGE_PX,
    resizeQuality: "high",
  };
  // Scaled decoding is never tried first for a small photo: it would enlarge one narrower than
  // MAX_IMAGE_EDGE_PX.
  const attempts = file.size > DECODE_SCALED_ABOVE_BYTES ? [scaled, fullSize] : [fullSize, scaled];
  for (const options of attempts) {
    try {
      return await decode(file, options);
    } catch {
      // Try the next way; null below when none works.
    }
  }
  return null;
}

/**
 * Shrinks a phone photo before it is uploaded: a 12-40 MB camera shot becomes a JPEG of a few
 * hundred KB, which matters on a partner's mobile data at the customer's door. Orientation is
 * applied (createImageBitmap honours EXIF), so the result is upright.
 *
 * Returns the original file when the browser cannot decode it (HEIC outside Safari, say) or when
 * compressing would not make it smaller. The server compresses again either way.
 */
export async function compressImage(file: File): Promise<File> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return file;
  const bitmap = await decodeForCompression(file);
  if (!bitmap) return file;
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    // Hand the pixel buffer back now rather than at the next GC: on a 2 GB phone it is the
    // difference between the camera returning and Android killing the browser.
    canvas.width = 0;
    canvas.height = 0;
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${name}.jpg`, { type: "image/jpeg", lastModified: file.lastModified });
  } finally {
    bitmap.close();
  }
}
