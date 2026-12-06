import { afterEach, describe, expect, it, vi } from 'vitest';

const authFetch = vi.fn();
const uploadWithProgress = vi.fn();
vi.mock('@/shared/auth/session', () => ({ authFetch: (...args: unknown[]) => authFetch(...args) }));
vi.mock('./uploadWithProgress', () => ({ uploadWithProgress: (...args: unknown[]) => uploadWithProgress(...args), parseRetryAfter: () => null }));

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

describe('uploadCiphertext', () => {
  afterEach(() => {
    authFetch.mockReset();
    uploadWithProgress.mockReset();
  });

  it('sends a small file with encrypted, its declared kind and its part, under a neutral name', async () => {
    const { uploadCiphertext } = await import('./encryptedUpload');
    uploadWithProgress.mockResolvedValue({ id: 'a1' });
    const onProgress = vi.fn();
    await uploadCiphertext(new Blob([new Uint8Array(40)]), { kind: 'image', part: 'thumbnail', onProgress });
    const [{ url, formData, onProgress: forwarded }] = uploadWithProgress.mock.calls[0] as [{ url: string; formData: FormData; onProgress: unknown }];
    expect(url).toMatch(/\/attachments$/);
    expect(formData.get('encrypted')).toBe('true');
    expect(formData.get('kind')).toBe('image');
    expect(formData.get('part')).toBe('thumbnail');
    expect(formData.get('purpose')).toBe('message');
    const file = formData.get('file') as File;
    expect(file.name).toBe('file');
    expect(file.type).toBe('application/octet-stream');
    expect(file.size).toBe(40);
    expect(forwarded).toBe(onProgress);
  });

  it('leaves part out for the file itself', async () => {
    const { uploadCiphertext } = await import('./encryptedUpload');
    uploadWithProgress.mockResolvedValue({ id: 'a1' });
    await uploadCiphertext(new Blob([new Uint8Array(4)]), { kind: 'file' });
    const [{ formData }] = uploadWithProgress.mock.calls[0] as [{ formData: FormData }];
    expect(formData.has('part')).toBe(false);
  });

  it('sends a key bundle for one member of a group with its group and recipient before the file part', async () => {
    const { uploadCiphertext } = await import('./encryptedUpload');
    uploadWithProgress.mockResolvedValue({ id: 'a3' });
    await uploadCiphertext(new Blob([new Uint8Array(8)]), { kind: 'file', bundle: { chatId: '77', recipientId: '1002' } });
    const [{ formData }] = uploadWithProgress.mock.calls[0] as [{ formData: FormData }];
    expect(formData.get('purpose')).toBe('key_bundle');
    expect(formData.get('chat_id')).toBe('77');
    expect(formData.get('recipient_id')).toBe('1002');
    expect([...formData.keys()].pop()).toBe('file');
  });

  it('opens a large key bundle upload session with its group and recipient', async () => {
    const { uploadCiphertext } = await import('./encryptedUpload');
    const { RESUMABLE_FROM } = await import('./resumableUpload');
    const size = RESUMABLE_FROM + 1;
    const session = { id: 's2', size, chunk_size: size, received: 0, expires_at: '2026-12-06T00:00:00Z' };
    authFetch.mockImplementation(async (url: string) => {
      if (url.endsWith('/upload-sessions')) return json(session, 201);
      if (url.includes('/chunks')) return json({ ...session, received: size });
      return json({ id: 'a4', kind: 'file', encrypted: true }, 201);
    });
    await uploadCiphertext(new Blob([new Uint8Array(size)]), { kind: 'file', bundle: { chatId: '77', recipientId: '1002' } });
    expect(JSON.parse(String(authFetch.mock.calls[0][1].body))).toEqual({
      purpose: 'key_bundle', filename: 'file', size, kind: 'file', encrypted: true, chat_id: '77', recipient_id: '1002',
    });
  });

  it('sends a large file through an encrypted upload session and counts ciphertext bytes', async () => {
    const { uploadCiphertext } = await import('./encryptedUpload');
    const { RESUMABLE_FROM } = await import('./resumableUpload');
    const size = RESUMABLE_FROM + 5;
    const session = { id: 's1', size, chunk_size: RESUMABLE_FROM, received: 0, expires_at: '2026-12-06T00:00:00Z' };
    authFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/upload-sessions')) return json(session, 201);
      if (url.includes('/chunks')) {
        const offset = Number(new URL(url, 'http://x').searchParams.get('offset'));
        return json({ ...session, received: offset + (init?.body as Blob).size });
      }
      return json({ id: 'a2', kind: 'video', encrypted: true }, 201);
    });
    const progress: number[] = [];
    const attachment = await uploadCiphertext(new Blob([new Uint8Array(size)]), { kind: 'video', onProgress: (percent) => progress.push(percent) });
    expect(attachment).toMatchObject({ id: 'a2' });
    expect(uploadWithProgress).not.toHaveBeenCalled();
    expect(JSON.parse(String(authFetch.mock.calls[0][1].body))).toEqual({ purpose: 'message', filename: 'file', size, kind: 'video', encrypted: true });
    expect(progress).toEqual([(RESUMABLE_FROM / size) * 100, 100]);
  });

  it('opens the upload session of a large import file with the import id, so it counts against the import limit', async () => {
    const { uploadCiphertext } = await import('./encryptedUpload');
    const { RESUMABLE_FROM } = await import('./resumableUpload');
    const size = RESUMABLE_FROM + 1;
    const session = { id: 's2', size, chunk_size: size, received: 0, expires_at: '2026-12-06T00:00:00Z' };
    authFetch.mockImplementation(async (url: string) => {
      if (url.endsWith('/upload-sessions')) return json(session, 201);
      if (url.includes('/chunks')) return json({ ...session, received: size });
      return json({ id: 'a3', kind: 'file', encrypted: true }, 201);
    });
    await uploadCiphertext(new Blob([new Uint8Array(size)]), { kind: 'file', importId: '42' });
    expect(JSON.parse(String(authFetch.mock.calls[0][1].body))).toEqual({ purpose: 'message', filename: 'file', size, kind: 'file', encrypted: true, import_id: '42' });
  });
});
