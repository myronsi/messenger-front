import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreparedImage } from '@/shared/lib/prepareImage';

const authFetch = vi.fn();
const uploadCiphertext = vi.fn();
const encryptText = vi.fn();
const encryptMedia = vi.fn();
const prepare = vi.fn();
const flatten = vi.fn();
vi.mock('@/shared/auth/session', () => ({ authFetch: (...args: unknown[]) => authFetch(...args) }));
vi.mock('@/shared/api/encryptedUpload', () => ({ uploadCiphertext: (...args: unknown[]) => uploadCiphertext(...args) }));
vi.mock('@/shared/lib/encryptedText', () => ({ encryptText: (...args: unknown[]) => encryptText(...args) }));
vi.mock('@/shared/e2eeMedia/mediaCrypto', () => ({ encryptMedia: (...args: unknown[]) => encryptMedia(...args) }));
vi.mock('@/shared/lib/prepareImage', () => ({ prepareImageForEncryption: (...args: unknown[]) => prepare(...args) }));
vi.mock('@/shared/ui/drawing/flattenDrawing', () => ({ flattenDrawing: (...args: unknown[]) => flatten(...args), drawnFileName: (name: string) => `${name}.png` }));

const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c'.repeat(100), session_id: 's', sender_key: 'k', device_id: 'D' };
const keyOf = (n: number) => n.toString(36).padStart(43, 'k');
let encrypted = 0;
let uploaded = 0;
const kinds: { kind: string; part?: string }[] = [];

const prepared = (name: string): PreparedImage => ({
  blob: new Blob([`${name} original`], { type: 'image/webp' }), mimetype: 'image/webp', w: 2560, h: 1920, thumbhash: '1QcSHQRnh493V4dIh4eXh1h4kJUI',
  thumbnail: { blob: new Blob([`${name} thumb`], { type: 'image/webp' }), w: 480, h: 360 },
  display: { blob: new Blob([`${name} display`], { type: 'image/webp' }), w: 1600, h: 1200 },
});

const form = (files: File[], extra: Record<string, string> = {}) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('file', file));
  formData.append('client_temp_id', 'tmp-1');
  Object.entries(extra).forEach(([key, value]) => formData.append(key, value));
  return formData;
};

const sent = () => authFetch.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>);
const contentOf = (call: number) => encryptText.mock.calls[call][0].content as Record<string, unknown> & { items: Record<string, never>[] };

beforeEach(() => {
  vi.resetAllMocks();
  encrypted = 0;
  uploaded = 0;
  kinds.length = 0;
  encryptMedia.mockImplementation(async (blob: Blob) => {
    encrypted += 1;
    return { ciphertext: blob, info: { key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: keyOf(encrypted) },
      iv: 'AAAAAAAAAAAAAAAAAAAAAA', hashes: { sha256: 'h'.repeat(43) }, v: 'v2' } };
  });
  uploadCiphertext.mockImplementation(async (_blob: Blob, options: { kind: string; part?: string }) => {
    kinds.push({ kind: options.kind, part: options.part });
    uploaded += 1;
    return { id: `att-${uploaded}` };
  });
  prepare.mockImplementation(async (file: File) => (file.name.endsWith('.heic') ? null : prepared(file.name)));
  encryptText.mockResolvedValue({ envelope, frankingCommitment: 'commitment' });
  authFetch.mockImplementation(async () => new Response(JSON.stringify({ id: 'm1' }), { status: 201 }));
});

describe('encrypted photos and albums', () => {
  it('sends an album as one envelope, each photo and part under its own key', async () => {
    const { createEncryptedUpload } = await import('./encryptedUpload');
    const progress: number[] = [];
    const files = [new File(['a'], 'a.jpg', { type: 'image/jpeg' }), new File(['b'], 'b.jpg', { type: 'image/jpeg' })];
    await createEncryptedUpload('7', ['1', '2'])({ url: '/messages/upload', formData: form(files, { caption: 'trip' }), onProgress: (p) => progress.push(p) });

    expect(kinds).toEqual([{ kind: 'image' }, { kind: 'image', part: 'thumbnail' }, { kind: 'image', part: 'display' },
      { kind: 'image' }, { kind: 'image', part: 'thumbnail' }, { kind: 'image', part: 'display' }]);
    expect(sent()).toEqual([{
      client_temp_id: 'tmp-1', type: 'file', attachment_ids: ['att-1', 'att-4'], attachment_parts: ['att-2', 'att-3', 'att-5', 'att-6'],
      encrypted: envelope, franking_commitment: 'commitment', reply_to: null,
    }]);
    const content = contentOf(0);
    expect(content).toMatchObject({ msgtype: 'io.messenger.album', body: 'trip' });
    expect(content.items).toHaveLength(2);
    expect(content.items[0]).toMatchObject({
      msgtype: 'm.image', body: '', file: { url: 'att-1', key: { k: keyOf(1) } },
      info: {
        mimetype: 'image/webp', w: 2560, h: 1920, 'io.messenger.filename': 'a.webp', 'io.messenger.thumbhash': '1QcSHQRnh493V4dIh4eXh1h4kJUI',
        thumbnail_file: { url: 'att-2', key: { k: keyOf(2) } }, thumbnail_info: { w: 480, h: 360 },
        'io.messenger.display_file': { url: 'att-3', key: { k: keyOf(3) } }, 'io.messenger.display_info': { w: 1600, h: 1200 },
      },
    });
    expect(new Set(Array.from({ length: 6 }, (_, n) => keyOf(n + 1))).size).toBe(6);
    expect(JSON.stringify(sent())).not.toContain(keyOf(1));
    expect(progress[progress.length - 1]).toBe(100);
    expect(progress.every((value, index) => index === 0 || value >= progress[index - 1])).toBe(true);
  });

  it('sends a photo the browser cannot decode as a file of its own, next to the album', async () => {
    const { createEncryptedUpload } = await import('./encryptedUpload');
    const files = ['a.jpg', 'b.heic', 'c.jpg'].map((name) => new File([name], name, { type: name.endsWith('.heic') ? 'image/heic' : 'image/jpeg' }));
    await createEncryptedUpload('7', ['1'])({ url: '/messages/upload', formData: form(files, { caption: 'trip', reply_to: '41' }) });
    const [album, file] = sent();
    expect(album).toMatchObject({ client_temp_id: 'tmp-1', attachment_ids: ['att-1', 'att-5'], reply_to: '41' });
    expect(file).toMatchObject({ type: 'file', attachment_id: 'att-4', reply_to: null });
    expect(file).not.toHaveProperty('attachment_parts');
    expect(file.client_temp_id).not.toBe('tmp-1');
    expect(contentOf(0).body).toBe('trip');
    expect(contentOf(1)).toMatchObject({ msgtype: 'm.file', body: '', info: { 'io.messenger.filename': 'b.heic' } });
    expect(kinds[3]).toEqual({ kind: 'file', part: undefined });
  });

  it('keeps a small drawing as vectors and flattens drawings that would not fit the envelope', async () => {
    const { createEncryptedUpload } = await import('./encryptedUpload');
    const small = { version: 1, items: [{ type: 'stroke', color: '#ef4444', width: 0.01, points: [0.1, 0.1, 0.2, 0.2] }] };
    const photo = new File(['a'], 'a.jpg', { type: 'image/jpeg' });
    await createEncryptedUpload('7', ['1'])({ url: '/messages/upload', formData: form([photo], { drawings: JSON.stringify([small]) }) });
    expect(contentOf(0)).toMatchObject({ msgtype: 'm.image', info: { 'io.messenger.drawing': small } });
    expect(flatten).not.toHaveBeenCalled();

    const big = { version: 1, items: [{ type: 'stroke', color: '#ef4444', width: 0.01, points: Array.from({ length: 9000 }, (_, n) => (n % 97) / 97) }] };
    flatten.mockResolvedValue(new Blob(['flat'], { type: 'image/png' }));
    await createEncryptedUpload('7', ['1'])({ url: '/messages/upload', formData: form([photo], { drawings: JSON.stringify([big]) }) });
    expect(flatten).toHaveBeenCalledWith(photo, big);
    expect(prepare.mock.calls[prepare.mock.calls.length - 1][0]).toMatchObject({ name: 'a.jpg.png', type: 'image/png' });
    expect(contentOf(1).info).not.toHaveProperty('io.messenger.drawing');
  });

  it('refuses a caption that cannot fit before uploading anything', async () => {
    const { ContentTooLarge, createEncryptedUpload } = await import('./encryptedUpload');
    const upload = createEncryptedUpload('7', ['1']);
    const formData = form([new File(['a'], 'a.jpg', { type: 'image/jpeg' })], { caption: 'я'.repeat(9000) });
    await expect(upload({ url: '/messages/upload', formData })).rejects.toBeInstanceOf(ContentTooLarge);
    expect(uploadCiphertext).not.toHaveBeenCalled();
  });
});
