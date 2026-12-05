import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DamagedFile, encryptFile } from './encryptedFile';

const release = vi.fn();
const acquireMedia = vi.fn();
const saveBlob = vi.fn();
vi.mock('@/shared/api/mediaCache', () => ({ acquireMedia: (...args: unknown[]) => acquireMedia(...args) }));
vi.mock('@/shared/lib/downloadFile', () => ({ saveBlob: (...args: unknown[]) => saveBlob(...args) }));

const URL_OF_FILE = 'https://api.test/api/v2/attachments/a1/content';
const plain = new TextEncoder().encode('quarterly numbers');

describe('decrypted media', () => {
  const blobs = new Map<string, Blob>();
  let made = 0;

  beforeEach(() => {
    made = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ blob: async () => blobs.get(url) })));
    URL.createObjectURL = vi.fn((blob: Blob) => {
      made += 1;
      const url = `blob:decrypted-${made}`;
      blobs.set(url, blob);
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => { blobs.delete(url); });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
    blobs.clear();
  });

  const cacheHolds = (ciphertext: Blob) => {
    blobs.set('blob:cached', ciphertext);
    acquireMedia.mockReturnValue({ promise: Promise.resolve('blob:cached'), release });
  };

  it('decrypts the cached ciphertext into an object URL that is revoked on release', async () => {
    const { ciphertext, info } = await encryptFile(new Blob([plain]));
    cacheHolds(ciphertext);
    const { acquireDecryptedMedia } = await import('./decryptedMedia');
    const media = acquireDecryptedMedia(URL_OF_FILE, info, 'text/plain');
    const url = await media.promise;
    expect(acquireMedia).toHaveBeenCalledWith(URL_OF_FILE);
    expect(release).toHaveBeenCalledOnce();
    const shown = blobs.get(url)!;
    expect(shown.type).toBe('text/plain');
    expect(Array.from(new Uint8Array(await shown.arrayBuffer()))).toEqual(Array.from(plain));
    media.release();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(url);
    expect(blobs.has(url)).toBe(false);
  });

  it('keeps only ciphertext in the media cache', async () => {
    const { ciphertext, info } = await encryptFile(new Blob([plain]));
    cacheHolds(ciphertext);
    const { decryptedBlob } = await import('./decryptedMedia');
    await decryptedBlob(URL_OF_FILE, info);
    const cached = new Uint8Array(await blobs.get('blob:cached')!.arrayBuffer());
    expect(Array.from(cached)).not.toEqual(Array.from(plain));
    expect(Array.from(cached)).toEqual(Array.from(new Uint8Array(await ciphertext.arrayBuffer())));
  });

  it('refuses a damaged file and makes no object URL', async () => {
    const { ciphertext, info } = await encryptFile(new Blob([plain]));
    const bytes = new Uint8Array(await ciphertext.arrayBuffer());
    bytes[0] ^= 1;
    cacheHolds(new Blob([bytes]));
    const { saveDecryptedFile } = await import('./decryptedMedia');
    await expect(saveDecryptedFile(URL_OF_FILE, info, 'numbers.txt')).rejects.toBeInstanceOf(DamagedFile);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(saveBlob).not.toHaveBeenCalled();
  });

  it('saves the decrypted file under its name and revokes the URL at once', async () => {
    const { ciphertext, info } = await encryptFile(new Blob([plain]));
    cacheHolds(ciphertext);
    const { saveDecryptedFile } = await import('./decryptedMedia');
    await saveDecryptedFile(URL_OF_FILE, info, 'numbers.txt');
    expect(saveBlob).toHaveBeenCalledWith('blob:decrypted-1', 'numbers.txt');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:decrypted-1');
  });

  it('makes no object URL once released', async () => {
    const { ciphertext, info } = await encryptFile(new Blob([plain]));
    cacheHolds(ciphertext);
    const { acquireDecryptedMedia } = await import('./decryptedMedia');
    const media = acquireDecryptedMedia(URL_OF_FILE, info);
    media.release();
    await expect(media.promise).rejects.toThrow('released');
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});
