const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const KEY_BYTES = 32;
const DEVICE_KEY_CHARS = 52;
const SERVER_KEY_CHARS = 32;
const VERIFIER_INFO = 'messenger/recovery/login-verifier/v1';
const SECRET_STORAGE_INFO = 'messenger/recovery/secret-storage/v1';

export type ParsedRecoveryKey = { kind: 'device'; key: Uint8Array<ArrayBuffer> } | { kind: 'server'; key: string };

export const encodeBase32 = (bytes: Uint8Array) => {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(buffer >> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
};

export const decodeBase32 = (text: string): Uint8Array<ArrayBuffer> | null => {
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) return null;
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 255);
    }
    buffer &= (1 << bits) - 1;
  }
  if (buffer !== 0) return null;
  return new Uint8Array(out);
};

export const normalizeRecoveryKey = (value: string) => value.replace(/[\s-]/g, '').toUpperCase();

export const createRecoveryKey = () => crypto.getRandomValues(new Uint8Array(KEY_BYTES));

export const formatRecoveryKey = (key: Uint8Array) => encodeBase32(key).match(/.{1,4}/g)!.join('-');

export const parseRecoveryKey = (value: string): ParsedRecoveryKey | null => {
  const compact = normalizeRecoveryKey(value);
  if (compact.length === SERVER_KEY_CHARS && /^[A-Z2-7]+$/.test(compact)) return { kind: 'server', key: compact };
  if (compact.length !== DEVICE_KEY_CHARS) return null;
  const key = decodeBase32(compact);
  return key?.length === KEY_BYTES ? { kind: 'device', key } : null;
};

export const hkdf = async (key: Uint8Array<ArrayBuffer>, info: string) => {
  const base = await crypto.subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode(info) }, base, 256,
  );
  return new Uint8Array(bits);
};

export const stripBase64Padding = (text: string) => {
  let end = text.length;
  while (end > 0 && text[end - 1] === '=') end -= 1;
  return text.slice(0, end);
};

export const base64Url = (bytes: Uint8Array) => {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return stripBase64Padding(btoa(binary).replace(/\+/g, '-').replace(/\//g, '_'));
};

export const deriveRecoveryVerifier = async (key: Uint8Array<ArrayBuffer>) => base64Url(await hkdf(key, VERIFIER_INFO));

export const deriveSecretStorageKey = (key: Uint8Array<ArrayBuffer>) => hkdf(key, SECRET_STORAGE_INFO);
