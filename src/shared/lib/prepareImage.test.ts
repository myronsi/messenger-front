import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compressImageForUpload } from './compressImage';
import { prepareImage, prepareImageForEncryption } from './prepareImage';

interface Encoding { type: string; width: number; height: number }

let bitmapSize = { width: 4000, height: 3000 };
let decodable = true;
const encodings: Encoding[] = [];
const close = vi.fn();
const bytes = (value: string) => Uint8Array.from([...value].map((char) => char.charCodeAt(0)));

const jpegWithGps = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 40]), bytes('Exif\0\0MM GPS 52.5200N 13.4050E'), new Uint8Array([0xff, 0xd9])],
  'IMG_0001.JPG', { type: 'image/jpeg' });

beforeEach(() => {
  bitmapSize = { width: 4000, height: 3000 };
  decodable = true;
  encodings.length = 0;
  close.mockClear();
  vi.stubGlobal('createImageBitmap', vi.fn(async () => {
    if (!decodable) throw new Error('cannot decode');
    return { ...bitmapSize, close };
  }));
  const createElement = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    if (tag !== 'canvas') return createElement(tag);
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        fillRect: vi.fn(),
        drawImage: vi.fn(),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(180) }),
      }),
      toBlob: (callback: (blob: Blob | null) => void, type: string) => {
        encodings.push({ type, width: canvas.width, height: canvas.height });
        callback(new Blob([`encoded ${canvas.width}x${canvas.height}`], { type }));
      },
    };
    return canvas;
  }) as typeof document.createElement);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('prepareImage', () => {
  it('re-encodes a phone photo so its EXIF and GPS never leave the device, with a thumbnail and a display copy', async () => {
    const prepared = await prepareImage(jpegWithGps());
    expect(prepared).not.toBeNull();
    expect(encodings).toContainEqual({ type: 'image/webp', width: 2560, height: 1920 });
    expect(prepared).toMatchObject({ mimetype: 'image/webp', w: 2560, h: 1920 });
    expect(prepared?.thumbnail).toMatchObject({ w: 480, h: 360 });
    expect(prepared?.display).toMatchObject({ w: 1600, h: 1200 });
    expect(prepared?.thumbnail?.blob.type).toBe('image/webp');
    for (const blob of [prepared?.blob, prepared?.thumbnail?.blob, prepared?.display?.blob]) {
      const text = await blob?.text();
      expect(text).not.toContain('Exif');
      expect(text).not.toContain('GPS');
    }
    expect(prepared?.thumbhash).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('re-encodes a small PNG too and makes no parts it does not need', async () => {
    bitmapSize = { width: 300, height: 200 };
    const png = new File([bytes('\x89PNG\r\n\x1a\ntEXtAuthor\0Jane Doe')], 'tiny.png', { type: 'image/png' });
    const prepared = await prepareImage(png);
    expect(prepared?.blob).not.toBe(png);
    expect(await prepared?.blob.text()).not.toContain('Jane');
    expect(prepared).toMatchObject({ w: 300, h: 200 });
    expect(prepared?.thumbnail).toBeUndefined();
    expect(prepared?.display).toBeUndefined();
  });

  it('adds a thumbnail but no display copy for a mid-sized photo', async () => {
    bitmapSize = { width: 1200, height: 900 };
    const prepared = await prepareImage(new File(['x'], 'a.jpg', { type: 'image/jpeg' }));
    expect(prepared?.thumbnail).toMatchObject({ w: 480, h: 360 });
    expect(prepared?.display).toBeUndefined();
  });

  it('keeps a GIF as it is', async () => {
    bitmapSize = { width: 200, height: 100 };
    const gif = new File([bytes('GIF89a animated frames')], 'cat.gif', { type: 'image/gif' });
    const prepared = await prepareImage(gif);
    expect(await prepared?.blob.text()).toBe('GIF89a animated frames');
    expect(prepared).toMatchObject({ mimetype: 'image/gif', w: 200, h: 100 });
    expect(prepared?.thumbnail).toBeUndefined();
  });

  it('gives nothing for an image the browser cannot decode, so it goes as a file', async () => {
    decodable = false;
    await expect(prepareImage(new File(['heic'], 'IMG.HEIC', { type: 'image/heic' }))).resolves.toBeNull();
  });

  it('does not encode the original again when the composer already compressed it', async () => {
    bitmapSize = { width: 4032, height: 3024 };
    const original = new File(['x'], 'IMG_2.jpeg', { type: 'image/jpeg' });
    Object.defineProperty(original, 'size', { value: 4 * 1024 * 1024 });
    const compressed = await compressImageForUpload(original);
    encodings.length = 0;
    bitmapSize = { width: 2560, height: 1920 };
    const prepared = await prepareImageForEncryption(compressed);
    expect(prepared?.blob).toBe(compressed);
    expect(encodings.map(({ width }) => width)).toEqual([480, 1600]);
  });
});
