import { afterEach, describe, expect, it, vi } from 'vitest';

const jsQR = vi.fn();
vi.mock('jsqr', () => ({ default: (...args: unknown[]) => jsQR(...args) }));

const { createQrBytesDecoder, createQrDecoder } = await import('./qrCamera');

const video = { videoWidth: 1280, videoHeight: 720 } as HTMLVideoElement;

describe('QR decoders', () => {
  afterEach(() => vi.restoreAllMocks());

  it('returns the raw bytes jsQR read, never the text', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(), getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    } as never);
    jsQR.mockReturnValue({ data: 'MATRIX', binaryData: [0x4d, 0x41, 0x00, 0xff, 0x80] });

    const decode = await createQrBytesDecoder();
    const bytes = await decode(video);

    expect(bytes).toBeInstanceOf(Uint8ClampedArray);
    expect(Array.from(bytes ?? [])).toEqual([0x4d, 0x41, 0x00, 0xff, 0x80]);
    expect(jsQR).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), 640, 360, { inversionAttempts: 'attemptBoth' });
  });

  it('keeps the text decoder for QR sign-in and finds nothing on an empty frame', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(), getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    } as never);
    jsQR.mockReturnValueOnce({ data: 'https://example.test/qr/1', binaryData: [1] }).mockReturnValueOnce(null);

    const decode = await createQrDecoder();
    expect(await decode(video)).toBe('https://example.test/qr/1');
    expect(await (await createQrBytesDecoder())(video)).toBeNull();
  });
});
