import { Attachment, EncryptedAttachment, initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { CHUNK, DamagedFile, decryptFile, encryptFile, type EncryptedFileInfo } from './encryptedFile';
import { createSha256 } from './sha256';

const MIB = 1024 * 1024;
const SIZES = [0, 1, 8 * MIB, 8 * MIB + 1];

const bytesOf = (size: number) => {
  const bytes = new Uint8Array(size);
  for (let offset = 0; offset < size; offset += 65536) crypto.getRandomValues(bytes.subarray(offset, Math.min(size, offset + 65536)));
  return bytes;
};

const read = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64').replace(/=+$/, '');

describe('EncryptedFile v2', () => {
  beforeAll(async () => {
    await initAsync();
  });

  it.each(SIZES)('decrypts what the Matrix SDK encrypted (%i bytes)', async (size) => {
    const plain = bytesOf(size);
    const encrypted = Attachment.encrypt(plain);
    const info = JSON.parse(encrypted.mediaEncryptionInfo as string) as EncryptedFileInfo;
    const out = await decryptFile(new Blob([new Uint8Array(encrypted.encryptedData)]), info, 'text/plain');
    expect(out.type).toBe('text/plain');
    expect(Buffer.compare(await read(out), plain)).toBe(0);
  });

  it.each(SIZES)('makes files the Matrix SDK decrypts (%i bytes)', async (size) => {
    const plain = bytesOf(size);
    const { ciphertext, info } = await encryptFile(new Blob([plain]));
    expect(ciphertext.size).toBe(size);
    expect(info).toMatchObject({ v: 'v2', key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true } });
    expect(Buffer.from(info.iv, 'base64').subarray(8)).toEqual(Buffer.alloc(8));
    const attachment = new EncryptedAttachment(await read(ciphertext), JSON.stringify(info));
    expect(Buffer.compare(Attachment.decrypt(attachment), plain)).toBe(0);
  });

  it('reports progress per chunk in ciphertext bytes', async () => {
    const seen: number[] = [];
    await encryptFile(new Blob([bytesOf(2 * CHUNK + 5)]), (done) => seen.push(done));
    expect(seen).toEqual([CHUNK, 2 * CHUNK, 2 * CHUNK + 5]);
  });

  it('refuses a file with one changed byte before decrypting it', async () => {
    const { ciphertext, info } = await encryptFile(new Blob([bytesOf(4096)]));
    const changed = await read(ciphertext);
    changed[100] ^= 1;
    await expect(decryptFile(new Blob([changed]), info)).rejects.toBeInstanceOf(DamagedFile);
  });

  it('refuses a key that is not A256CTR v2', async () => {
    const { ciphertext, info } = await encryptFile(new Blob([bytesOf(16)]));
    await expect(decryptFile(ciphertext, { ...info, v: 'v1' as 'v2' })).rejects.toBeInstanceOf(DamagedFile);
  });

  it.each([0, 1, 55, 56, 63, 64, 65, 1000, 3 * MIB + 7])('hashes %i bytes like WebCrypto, in any split', async (size) => {
    const bytes = bytesOf(size);
    const hash = createSha256();
    const split = Math.floor(size / 3);
    hash.update(bytes.subarray(0, split));
    hash.update(bytes.subarray(split, split + 1));
    hash.update(bytes.subarray(split + 1));
    expect(base64(hash.digest())).toBe(base64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))));
  });
});
