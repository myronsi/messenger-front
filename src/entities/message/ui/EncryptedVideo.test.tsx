import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/shared/contexts/LanguageProvider';
import { videoContent } from '@/shared/e2eeMedia/content';
import type { EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';
import { EncryptedVideo } from './EncryptedVideo';

const playbackUrl = vi.hoisted(() => vi.fn());
const fetchMedia = vi.hoisted(() => vi.fn());
const decryptMedia = vi.hoisted(() => vi.fn());
const saveDecryptedFile = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/playbackUrl', async (original) => ({ ...await original<typeof import('@/shared/api/playbackUrl')>(), playbackUrl, usePlaybackUrl: playbackUrl, warmPlaybackUrl: playbackUrl }));
vi.mock('@/shared/api/fetchMedia', () => ({ fetchMedia }));
vi.mock('@/shared/e2eeMedia/mediaCrypto', () => ({ decryptMedia }));
vi.mock('@/shared/e2eeMedia/decryptedMedia', () => ({
  saveDecryptedFile, acquireDecryptedMedia: () => ({ promise: new Promise(() => undefined), release: vi.fn() }),
}));

const encryptedFile = (url: string): EncryptedFile => ({
  url, key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: 'a'.repeat(43) },
  iv: 'AAAAAAAAAAAAAAAAAAAAAA', hashes: { sha256: 'b'.repeat(43) }, v: 'v2',
});
const URL_OF_VIDEO = '/api/v2/attachments/0b8f5a8e-3c1d-4d8e-9a77-1f2e3d4c5b6a/content';
const clip = (mimetype: string) => videoContent({
  file: encryptedFile('v1'), name: 'beach.mp4', mimetype, size: 8, w: 1280, h: 720, duration: 12300,
});

const renderVideo = (mimetype: string) => render(
  <LanguageProvider>
    <EncryptedVideo item={clip(mimetype)} url={URL_OF_VIDEO} attachments={[{ id: 'v1', kind: 'video', part: null, url: URL_OF_VIDEO }]} />
  </LanguageProvider>,
);

beforeEach(() => {
  localStorage.setItem('language', 'en');
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((type: string) => (type === 'video/mp4' ? 'probably' : ''));
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:decrypted-video'), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  playbackUrl.mockReset();
  fetchMedia.mockReset();
  decryptMedia.mockReset();
});

describe('EncryptedVideo', () => {
  it('downloads the whole file with progress, decrypts it and plays it from memory without a playback token', async () => {
    let finish: () => void = () => undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(4));
        finish = () => { controller.enqueue(new Uint8Array(4)); controller.close(); };
      },
    });
    fetchMedia.mockResolvedValue(new Response(body, { status: 200, headers: { 'Content-Length': '8' } }));
    decryptMedia.mockResolvedValue(new Blob(['plain video'], { type: 'video/mp4' }));
    renderVideo('video/mp4');

    expect(screen.getByText('0:12')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('encrypted-video-play'));
    await waitFor(() => expect(screen.getByTestId('progress-circle')).toBeInTheDocument());
    finish();

    const player = await screen.findByTestId('encrypted-video-player');
    expect(player).toHaveAttribute('src', 'blob:decrypted-video');
    expect(fetchMedia.mock.calls[0][0]).toBe(URL_OF_VIDEO);
    expect(decryptMedia).toHaveBeenCalledWith(expect.any(Blob), encryptedFile('v1'), 'video/mp4');
    expect(playbackUrl).not.toHaveBeenCalled();
  });

  it('offers Download for a codec the browser cannot play', () => {
    saveDecryptedFile.mockResolvedValue(undefined);
    renderVideo('video/x-matroska');
    expect(screen.getByTestId('encrypted-video-unplayable')).toHaveTextContent("This video can't be played here");
    expect(screen.queryByTestId('encrypted-video-play')).toBeNull();
    fireEvent.click(screen.getByTestId('download-file'));
    expect(saveDecryptedFile).toHaveBeenCalledWith(URL_OF_VIDEO, encryptedFile('v1'), 'beach.mp4', expect.any(AbortSignal));
    expect(fetchMedia).not.toHaveBeenCalled();
  });

  it('falls back to Download when the decrypted video does not play', async () => {
    fetchMedia.mockResolvedValue(new Response(new Uint8Array(8), { status: 200 }));
    decryptMedia.mockResolvedValue(new Blob(['plain video'], { type: 'video/mp4' }));
    renderVideo('video/mp4');
    fireEvent.click(screen.getByTestId('encrypted-video-play'));
    fireEvent.error(await screen.findByTestId('encrypted-video-player'));

    expect(screen.getByTestId('encrypted-video-unplayable')).toBeInTheDocument();
    expect(screen.getByTestId('download-file')).toBeInTheDocument();
    expect(playbackUrl).not.toHaveBeenCalled();
  });

  it('plays the smaller copy first, even when the original cannot play here, and still downloads the original', async () => {
    const URL_OF_COPY = '/api/v2/attachments/7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f/content';
    fetchMedia.mockResolvedValue(new Response(new Uint8Array(8), { status: 200 }));
    decryptMedia.mockResolvedValue(new Blob(['small video'], { type: 'video/mp4' }));
    saveDecryptedFile.mockResolvedValue(undefined);
    const item = videoContent({
      file: encryptedFile('v1'), name: 'beach.mov', mimetype: 'video/quicktime', size: 80, w: 1920, h: 1080, duration: 12300,
      display: { file: encryptedFile('d1'), info: { mimetype: 'video/mp4', size: 8, w: 1280, h: 720 } },
    });
    const attachments = [{ id: 'v1', kind: 'video', part: null, url: URL_OF_VIDEO }, { id: 'd1', kind: 'video', part: 'display', url: URL_OF_COPY }] as const;
    render(<LanguageProvider><EncryptedVideo item={item} url={URL_OF_VIDEO} attachments={[...attachments]} /></LanguageProvider>);

    fireEvent.click(screen.getByTestId('download-file'));
    expect(saveDecryptedFile).toHaveBeenCalledWith(URL_OF_VIDEO, encryptedFile('v1'), 'beach.mov', expect.any(AbortSignal));

    fireEvent.click(screen.getByTestId('encrypted-video-play'));
    expect(await screen.findByTestId('encrypted-video-player')).toHaveAttribute('src', 'blob:decrypted-video');
    expect(fetchMedia.mock.calls.map(([url]) => url)).toEqual([expect.stringContaining(URL_OF_COPY)]);
    expect(decryptMedia).toHaveBeenCalledWith(expect.any(Blob), encryptedFile('d1'), 'video/mp4');
  });
});
