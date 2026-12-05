import { createSha256 } from './sha256';

export interface EncryptedFileKey {
  kty: 'oct';
  alg: 'A256CTR';
  key_ops: ('encrypt' | 'decrypt')[];
  ext: true;
  k: string;
}

export interface EncryptedFile {
  url: string;
  key: EncryptedFileKey;
  iv: string;
  hashes: { sha256: string };
  v: 'v2';
}

export type EncryptedFileInfo = Omit<EncryptedFile, 'url'>;

export class DamagedFile extends Error {
  constructor() { super('The file does not match its hash.'); }
}

export const CHUNK = 1024 * 1024;
const BLOCK = 16;

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/=+$/, '');
const fromBase64 = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=')), (char) => char.charCodeAt(0));

const counterAt = (iv: Uint8Array, offset: number) => {
  const counter = new Uint8Array(iv);
  let carry = offset / BLOCK;
  for (let index = 15; index >= 8 && carry > 0; index -= 1) {
    const sum = counter[index] + (carry % 256);
    counter[index] = sum & 0xff;
    carry = Math.floor(carry / 256) + (sum >> 8);
  }
  return counter;
};

const transform = async (key: CryptoKey, iv: Uint8Array, offset: number, bytes: Uint8Array<ArrayBuffer>, mode: 'encrypt' | 'decrypt') => {
  const params = { name: 'AES-CTR', counter: counterAt(iv, offset), length: 64 };
  return new Uint8Array(mode === 'encrypt' ? await crypto.subtle.encrypt(params, key, bytes) : await crypto.subtle.decrypt(params, key, bytes));
};

const chunks = async function* (blob: Blob) {
  for (let offset = 0; offset < blob.size; offset += CHUNK) {
    yield { offset, bytes: new Uint8Array(await blob.slice(offset, offset + CHUNK).arrayBuffer()) };
  }
};

export const encryptFile = async (blob: Blob, onProgress?: (done: number) => void) => {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = new Uint8Array(16);
  iv.set(crypto.getRandomValues(new Uint8Array(8)));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-CTR', true, ['encrypt', 'decrypt']);
  const jwk = await crypto.subtle.exportKey('jwk', key);
  raw.fill(0);
  const hash = createSha256();
  const parts: BlobPart[] = [];
  for await (const { offset, bytes } of chunks(blob)) {
    const encrypted = await transform(key, iv, offset, bytes, 'encrypt');
    hash.update(encrypted);
    parts.push(encrypted);
    onProgress?.(offset + bytes.length);
  }
  const info: EncryptedFileInfo = {
    key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: String(jwk.k) },
    iv: base64(iv), hashes: { sha256: base64(hash.digest()) }, v: 'v2',
  };
  return { ciphertext: new Blob(parts, { type: 'application/octet-stream' }), info };
};

export const ciphertextHash = async (blob: Blob) => {
  const hash = createSha256();
  for await (const { bytes } of chunks(blob)) hash.update(bytes);
  return base64(hash.digest());
};

export const decryptFile = async (ciphertext: Blob, info: EncryptedFileInfo, type = 'application/octet-stream') => {
  if (info.v !== 'v2' || info.key.alg !== 'A256CTR') throw new DamagedFile();
  if (await ciphertextHash(ciphertext) !== info.hashes.sha256.replace(/=+$/, '')) throw new DamagedFile();
  const key = await crypto.subtle.importKey('jwk', { ...info.key, key_ops: ['encrypt', 'decrypt'] }, 'AES-CTR', false, ['decrypt']);
  const iv = fromBase64(info.iv);
  const parts: BlobPart[] = [];
  for await (const { offset, bytes } of chunks(ciphertext)) parts.push(await transform(key, iv, offset, bytes, 'decrypt'));
  return new Blob(parts, { type });
};
