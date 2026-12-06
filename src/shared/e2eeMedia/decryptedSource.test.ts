import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthenticatedMedia } from '@/shared/api/useAuthenticatedMedia';
import { decryptedBlob } from './decryptedMedia';
import { DamagedFile, type EncryptedFile } from './encryptedFile';
import {
  acquireDecryptedSource, decryptedSource, decryptedSourceBlob, isDecryptedSource, peekDecryptedSource, resetDecryptedSources,
} from './decryptedSource';

vi.mock('./decryptedMedia', () => ({ decryptedBlob: vi.fn() }));
vi.mock('@/shared/auth/session', async (importOriginal) => ({ ...await importOriginal<object>(), useAccessToken: () => 'token' }));

const KEY = 'k'.repeat(43);
const file = (url: string): EncryptedFile => ({
  url, key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: KEY },
  iv: 'AAAAAAAAAAAAAAAAAAAAAA', hashes: { sha256: `${url}${'h'.repeat(40)}` }, v: 'v2',
});
const URL_A1 = '/api/v2/attachments/a1/content';

let created = 0;
const revoke = vi.fn();

beforeEach(() => {
  created = 0;
  resetDecryptedSources();
  revoke.mockReset();
  vi.mocked(decryptedBlob).mockReset().mockResolvedValue(new Blob(['pixels'], { type: 'image/webp' }));
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => `blob:${(created += 1)}`, revokeObjectURL: revoke }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('decrypted media sources', () => {
  it('names a part without its key and decrypts it once for every image that shows it', async () => {
    vi.useFakeTimers();
    const source = decryptedSource(URL_A1, file('a1'), 'image/webp');
    expect(isDecryptedSource(source)).toBe(true);
    expect(source).not.toContain(KEY);
    const first = acquireDecryptedSource(source);
    const second = acquireDecryptedSource(source);
    await expect(first.promise).resolves.toBe('blob:1');
    await expect(second.promise).resolves.toBe('blob:1');
    expect(decryptedBlob).toHaveBeenCalledOnce();
    expect(decryptedBlob).toHaveBeenCalledWith(URL_A1, file('a1'), 'image/webp');
    expect(peekDecryptedSource(source)).toBe('blob:1');
    first.release();
    second.release();
    second.release();
    vi.advanceTimersByTime(4_999);
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revoke).toHaveBeenCalledWith('blob:1');
    expect(peekDecryptedSource(source)).toBeUndefined();
  });

  it('keeps the object URL when the image shows again soon, as when the viewer opens', async () => {
    vi.useFakeTimers();
    const source = decryptedSource(URL_A1, file('a1'), 'image/webp');
    const bubble = acquireDecryptedSource(source);
    await bubble.promise;
    bubble.release();
    vi.advanceTimersByTime(1_000);
    const viewer = acquireDecryptedSource(source);
    await expect(viewer.promise).resolves.toBe('blob:1');
    vi.advanceTimersByTime(10_000);
    expect(revoke).not.toHaveBeenCalled();
    expect(decryptedBlob).toHaveBeenCalledOnce();
  });

  it('drops a damaged part so the next image tries again, and decrypts on download', async () => {
    vi.mocked(decryptedBlob).mockRejectedValueOnce(new DamagedFile());
    const source = decryptedSource(URL_A1, file('a1'), 'image/webp');
    await expect(acquireDecryptedSource(source).promise).rejects.toBeInstanceOf(DamagedFile);
    await expect(acquireDecryptedSource(source).promise).resolves.toBe('blob:1');
    await expect(decryptedSourceBlob(source)).resolves.toBeInstanceOf(Blob);
    await expect(decryptedSourceBlob('e2ee-media:unknown')).rejects.toThrow();
  });

  it('shows an encrypted part through the authenticated media hook and releases it on unmount', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const source = decryptedSource(URL_A1, file('a1'), 'image/webp');
    const { result, unmount } = renderHook(() => useAuthenticatedMedia(source));
    await waitFor(() => expect(result.current).toBe('blob:1'));
    unmount();
    vi.advanceTimersByTime(5_000);
    expect(revoke).toHaveBeenCalledWith('blob:1');
  });
});
