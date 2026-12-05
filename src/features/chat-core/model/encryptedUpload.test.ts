import { afterEach, describe, expect, it, vi } from 'vitest';

const authFetch = vi.fn();
const uploadCiphertext = vi.fn();
const encryptText = vi.fn();
const encryptMedia = vi.fn();
vi.mock('@/shared/auth/session', () => ({ authFetch: (...args: unknown[]) => authFetch(...args) }));
vi.mock('@/shared/api/encryptedUpload', () => ({ uploadCiphertext: (...args: unknown[]) => uploadCiphertext(...args) }));
vi.mock('@/shared/lib/encryptedText', () => ({ encryptText: (...args: unknown[]) => encryptText(...args) }));
vi.mock('@/shared/e2eeMedia/mediaCrypto', () => ({ encryptMedia: (...args: unknown[]) => encryptMedia(...args) }));

const info = {
  key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: 'k'.repeat(43) },
  iv: 'AAAAAAAAAAAAAAAAAAAAAA', hashes: { sha256: 'h'.repeat(43) }, v: 'v2',
};
const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c'.repeat(100), session_id: 's', sender_key: 'k', device_id: 'D' };

const form = (file: File, extra: Record<string, string> = {}) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('chat_id', '7');
  formData.append('client_temp_id', 'tmp-1');
  Object.entries(extra).forEach(([key, value]) => formData.append(key, value));
  return formData;
};

describe('encrypted file send', () => {
  afterEach(() => vi.resetAllMocks());

  it('uploads only ciphertext and sends the file key inside the envelope', async () => {
    const { createEncryptedUpload } = await import('./encryptedUpload');
    const ciphertext = new Blob([new Uint8Array(12)]);
    encryptMedia.mockImplementation(async (_file: Blob, onProgress: (done: number) => void) => {
      onProgress(12);
      return { ciphertext, info };
    });
    uploadCiphertext.mockImplementation(async (_blob: Blob, options: { onProgress: (percent: number) => void }) => {
      options.onProgress(50);
      options.onProgress(100);
      return { id: 'att-1' };
    });
    encryptText.mockResolvedValue({ envelope, frankingCommitment: 'commitment' });
    authFetch.mockResolvedValue(new Response(JSON.stringify({ id: 'm1' }), { status: 201 }));
    const progress: number[] = [];
    const upload = createEncryptedUpload('7', ['1', '2']);
    const file = new File([new Uint8Array(12)], 'plan.pdf', { type: 'application/pdf' });
    const created = await upload({ url: '/messages/upload', formData: form(file, { caption: ' see page 2 ', reply_to: '41' }), onProgress: (percent) => progress.push(percent) });

    expect(created).toEqual({ id: 'm1' });
    expect(uploadCiphertext.mock.calls[0][0]).toBe(ciphertext);
    expect(uploadCiphertext.mock.calls[0][1]).toMatchObject({ kind: 'file' });
    const content = {
      msgtype: 'm.file', body: 'see page 2', file: { url: 'att-1', ...info },
      info: { mimetype: 'application/pdf', size: 12, 'io.messenger.filename': 'plan.pdf' },
    };
    expect(encryptText).toHaveBeenCalledWith({ chatId: '7', memberIds: ['1', '2'], body: 'see page 2', content });
    const [url, init] = authFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/chats\/7\/messages$/);
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toEqual({ client_temp_id: 'tmp-1', type: 'file', attachment_id: 'att-1', encrypted: envelope, franking_commitment: 'commitment', reply_to: '41' });
    expect(JSON.stringify(body)).not.toContain(info.key.k);
    expect(progress).toEqual([10, 52.5, 95, 100]);
  });

  it('refuses a message whose envelope is over 24 KiB', async () => {
    const { ContentTooLarge, createEncryptedUpload } = await import('./encryptedUpload');
    encryptMedia.mockResolvedValue({ ciphertext: new Blob(['x']), info });
    uploadCiphertext.mockResolvedValue({ id: 'att-1' });
    encryptText.mockResolvedValue({ envelope: { ...envelope, ciphertext: 'c'.repeat(24 * 1024 + 1) }, frankingCommitment: 'commitment' });
    const upload = createEncryptedUpload('7', ['1']);
    await expect(upload({ url: '/messages/upload', formData: form(new File(['x'], 'a.txt')) })).rejects.toBeInstanceOf(ContentTooLarge);
    expect(authFetch).not.toHaveBeenCalled();
  });

  it('stops before sending when cancelled', async () => {
    const { createEncryptedUpload } = await import('./encryptedUpload');
    const controller = new AbortController();
    encryptMedia.mockResolvedValue({ ciphertext: new Blob(['x']), info });
    uploadCiphertext.mockImplementation(async () => {
      controller.abort();
      return { id: 'att-1' };
    });
    encryptText.mockResolvedValue({ envelope, frankingCommitment: 'commitment' });
    const upload = createEncryptedUpload('7', ['1']);
    await expect(upload({ url: '/messages/upload', formData: form(new File(['x'], 'a.txt')), signal: controller.signal })).rejects.toThrow('Upload cancelled');
    expect(authFetch).not.toHaveBeenCalled();
  });
});
