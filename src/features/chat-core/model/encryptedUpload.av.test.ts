import { afterEach, describe, expect, it, vi } from 'vitest';
import { videoContent, voiceContent } from '@/shared/e2eeMedia/content';
import type { UploadedParts } from './encryptedItem';

const authFetch = vi.fn();
const uploadCiphertext = vi.fn();
const encryptText = vi.fn();
const encryptMedia = vi.fn();
const prepareAv = vi.fn();
vi.mock('@/shared/auth/session', () => ({ authFetch: (...args: unknown[]) => authFetch(...args) }));
vi.mock('@/shared/api/encryptedUpload', () => ({ uploadCiphertext: (...args: unknown[]) => uploadCiphertext(...args) }));
vi.mock('@/shared/lib/encryptedText', () => ({ encryptText: (...args: unknown[]) => encryptText(...args) }));
vi.mock('@/shared/e2eeMedia/mediaCrypto', () => ({ encryptMedia: (...args: unknown[]) => encryptMedia(...args) }));
vi.mock('./encryptedAv', () => ({ prepareAv: (...args: unknown[]) => prepareAv(...args) }));

const info = (k: string) => ({
  key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k }, iv: 'AAAAAAAAAAAAAAAAAAAAAA', hashes: { sha256: 'h'.repeat(43) }, v: 'v2',
});
const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c'.repeat(100), session_id: 's', sender_key: 'k', device_id: 'D' };
const waveform = Array.from({ length: 64 }, (_, bar) => bar * 4);

const form = (file: File, extra: Record<string, string> = {}) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('client_temp_id', 'tmp-1');
  Object.entries(extra).forEach(([key, value]) => formData.append(key, value));
  return formData;
};

const sentBody = () => JSON.parse(String((authFetch.mock.calls[0] as [string, RequestInit])[1].body)) as Record<string, unknown>;

describe('encrypted voice and video send', () => {
  afterEach(() => vi.resetAllMocks());

  it('sends a recorded voice message as declared voice with the measured duration and waveform inside the envelope', async () => {
    const { createEncryptedUpload } = await import('./encryptedUpload');
    prepareAv.mockResolvedValue({ kind: 'voice', parts: [], content: (source: Parameters<typeof voiceContent>[0]) => voiceContent({ ...source, duration: 2345, waveform }) });
    encryptMedia.mockResolvedValue({ ciphertext: new Blob(['cipher']), info: info('v'.repeat(43)) });
    uploadCiphertext.mockResolvedValue({ id: 'att-voice' });
    encryptText.mockResolvedValue({ envelope, frankingCommitment: 'commitment' });
    authFetch.mockResolvedValue(new Response(JSON.stringify({ id: 'm1' }), { status: 201 }));
    const recorded = new File([new Uint8Array(32)], 'voice.webm', { type: 'audio/webm' });

    await createEncryptedUpload('7', ['2'])({ url: 'https://api.test/api/v2/messages/vm', formData: form(recorded, { reply_to: '5' }) });

    expect(prepareAv).toHaveBeenCalledWith(recorded, true);
    expect(uploadCiphertext.mock.calls[0][1]).toMatchObject({ kind: 'voice' });
    const sent = encryptText.mock.calls[0][0] as { body: string; content: Record<string, unknown> };
    expect(sent.body).toBe('');
    expect(sent.content).toMatchObject({
      msgtype: 'm.audio', 'io.messenger.voice': true, file: { url: 'att-voice' },
      info: { mimetype: 'audio/webm', duration: 2345, 'io.messenger.waveform': waveform, 'io.messenger.filename': 'voice.webm' },
    });
    expect(sentBody()).toEqual({
      client_temp_id: 'tmp-1', type: 'voice', attachment_id: 'att-voice', encrypted: envelope, franking_commitment: 'commitment', reply_to: '5',
    });
  });

  it('uploads the video poster as an encrypted thumbnail part and names it in attachment_parts', async () => {
    const { createEncryptedUpload } = await import('./encryptedUpload');
    const poster = new Blob([new Uint8Array(900)], { type: 'image/webp' });
    prepareAv.mockResolvedValue({
      kind: 'video', parts: [{ part: 'thumbnail', blob: poster, w: 480, h: 270 }],
      content: (source: Parameters<typeof videoContent>[0], caption: string, parts: UploadedParts) => videoContent({
        ...source, w: 1280, h: 720, duration: 12300, thumbhash: 'HASH', ...(parts.thumbnail ? { thumbnail: parts.thumbnail } : {}),
      }, caption),
    });
    encryptMedia
      .mockResolvedValueOnce({ ciphertext: new Blob(['video']), info: info('f'.repeat(43)) })
      .mockResolvedValueOnce({ ciphertext: new Blob(['poster']), info: info('p'.repeat(43)) });
    uploadCiphertext.mockResolvedValueOnce({ id: 'att-video' }).mockResolvedValueOnce({ id: 'att-thumb' });
    encryptText.mockResolvedValue({ envelope, frankingCommitment: 'commitment' });
    authFetch.mockResolvedValue(new Response(JSON.stringify({ id: 'm2' }), { status: 201 }));
    const clip = new File([new Uint8Array(64)], 'clip.mp4', { type: 'video/mp4' });

    await createEncryptedUpload('7', ['2'])({ url: '/messages/upload', formData: form(clip, { caption: ' beach ' }) });

    expect(encryptMedia.mock.calls[1][0]).toBe(poster);
    expect(uploadCiphertext.mock.calls[0][1]).toMatchObject({ kind: 'video' });
    expect(uploadCiphertext.mock.calls[1][1]).toMatchObject({ kind: 'video', part: 'thumbnail' });
    const sent = encryptText.mock.calls[0][0] as { body: string; content: Record<string, unknown> };
    expect(sent.content).toMatchObject({
      msgtype: 'm.video', body: 'beach', file: { url: 'att-video' },
      info: {
        mimetype: 'video/mp4', w: 1280, h: 720, duration: 12300, 'io.messenger.thumbhash': 'HASH',
        thumbnail_file: { url: 'att-thumb' }, thumbnail_info: { mimetype: 'image/webp', size: 900, w: 480, h: 270 },
      },
    });
    const body = sentBody();
    expect(body).toMatchObject({ type: 'file', attachment_id: 'att-video', attachment_parts: ['att-thumb'], franking_commitment: 'commitment' });
    expect(JSON.stringify(body)).not.toContain('p'.repeat(43));
    expect(JSON.stringify(body)).not.toContain('clip.mp4');
  });

  it('refuses a video over the video limit before encrypting it', async () => {
    const { createEncryptedUpload } = await import('./encryptedUpload');
    prepareAv.mockResolvedValue({ kind: 'video', parts: [], content: vi.fn() });
    const clip = new File(['x'], 'clip.mp4', { type: 'video/mp4' });
    Object.defineProperty(clip, 'size', { value: 100 * 1024 * 1024 + 1 });

    await expect(createEncryptedUpload('7', ['2'])({ url: '/messages/upload', formData: form(clip) })).rejects.toMatchObject({ status: 413 });
    expect(encryptMedia).not.toHaveBeenCalled();
  });
});
