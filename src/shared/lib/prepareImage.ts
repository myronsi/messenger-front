import { MAX_DIMENSION, THUMBNAIL_LIMIT, UPLOAD_LIMITS } from '@/shared/e2eeMedia/content';
import { isAnimatedWebPHeader, stripWebPMetadata } from './animatedWebP';
import { compressionWorker, draw, encodeImage, hasCanvas, MAX_IMAGE_EDGE, originalOf } from './compressImage';
import { MAX_THUMBHASH_SIDE, rgbaToThumbHash, thumbHashBase64 } from './thumbhash';

export interface PreparedPart {
  blob: Blob;
  w: number;
  h: number;
}

export interface PreparedImage extends PreparedPart {
  mimetype: string;
  thumbnail?: PreparedPart;
  display?: PreparedPart;
  thumbhash?: string;
}

export const THUMBNAIL_EDGE = 480;
export const DISPLAY_EDGE = 1600;
const WORKER_TIMEOUT_MS = 60_000;

const isGif = (bytes: Uint8Array) => bytes.length >= 4 && String.fromCharCode(...bytes.subarray(0, 4)) === 'GIF8';

const animatedOriginal = async (file: Blob) => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isGif(bytes)) return new Blob([bytes], { type: 'image/gif' });
  return isAnimatedWebPHeader(bytes) ? new Blob([stripWebPMetadata(bytes)], { type: 'image/webp' }) : null;
};

const longEdge = (bitmap: ImageBitmap) => Math.max(bitmap.width, bitmap.height);

const part = async (bitmap: ImageBitmap, edge: number, limit: number): Promise<PreparedPart | null> => {
  const encoded = await encodeImage(bitmap, Math.min(1, edge / longEdge(bitmap)), true, limit);
  return encoded && { blob: encoded.blob, w: encoded.width, h: encoded.height };
};

const thumbhashOf = (bitmap: ImageBitmap) => {
  const drawn = draw(bitmap, Math.min(1, MAX_THUMBHASH_SIDE / longEdge(bitmap)));
  if (!drawn) return undefined;
  const { width, height } = drawn.canvas;
  const { data } = drawn.context.getImageData(0, 0, width, height);
  return thumbHashBase64(rgbaToThumbHash(width, height, data));
};

const fits = (image: PreparedPart, limit: number) => image.blob.size <= limit && image.w <= MAX_DIMENSION && image.h <= MAX_DIMENSION;

export const prepareImage = async (file: Blob, clean = false): Promise<PreparedImage | null> => {
  if (typeof createImageBitmap !== 'function' || !hasCanvas()) return null;
  let bitmap: ImageBitmap | undefined;
  try {
    const animated = await animatedOriginal(file);
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const thumbhash = thumbhashOf(bitmap);
    const extras = thumbhash ? { thumbhash } : {};
    if (animated) {
      const image = { blob: animated, w: bitmap.width, h: bitmap.height };
      return fits(image, UPLOAD_LIMITS.image) ? { ...image, mimetype: animated.type, ...extras } : null;
    }
    const original = clean ? { blob: file, w: bitmap.width, h: bitmap.height } : await part(bitmap, MAX_IMAGE_EDGE, UPLOAD_LIMITS.image);
    if (!original || !fits(original, UPLOAD_LIMITS.image)) return null;
    const thumbnail = longEdge(bitmap) > THUMBNAIL_EDGE ? await part(bitmap, THUMBNAIL_EDGE, THUMBNAIL_LIMIT) : null;
    const display = longEdge(bitmap) > DISPLAY_EDGE ? await part(bitmap, DISPLAY_EDGE, UPLOAD_LIMITS.image) : null;
    return {
      ...original, mimetype: original.blob.type, ...extras, ...(thumbnail ? { thumbnail } : {}), ...(display ? { display } : {}),
    };
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
};

interface PrepareReply { id: number; prepared: PreparedImage | null }

let sequence = 0;

export const prepareImageForEncryption = (file: File) => new Promise<PreparedImage | null>((resolve) => {
  const clean = !!originalOf(file);
  const target = compressionWorker();
  if (!target) {
    void prepareImage(file, clean).then(resolve);
    return;
  }
  sequence += 1;
  const id = -sequence;
  const done = (prepared: PreparedImage | null | Promise<PreparedImage | null>) => {
    window.clearTimeout(timer);
    target.removeEventListener('message', onMessage);
    resolve(prepared);
  };
  const onMessage = (event: MessageEvent<PrepareReply>) => {
    if (event.data?.id === id && 'prepared' in event.data) done(event.data.prepared);
  };
  const timer = window.setTimeout(() => done(prepareImage(file, clean)), WORKER_TIMEOUT_MS);
  target.addEventListener('message', onMessage);
  target.postMessage({ id, file, prepare: true, clean });
});
