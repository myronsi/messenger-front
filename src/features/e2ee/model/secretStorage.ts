import { stripBase64Padding } from '@/shared/auth/deviceRecoveryKey';

export const SECRET_STORAGE_ALGORITHM = 'm.secret_storage.v1.aes-hmac-sha2';

export interface EncryptedSecret {
  iv: string;
  ciphertext: string;
  mac: string;
}

export interface SecretStorageKeyDescription {
  algorithm: typeof SECRET_STORAGE_ALGORITHM;
  name?: string;
  iv: string;
  mac: string;
}

const encoder = new TextEncoder();
const ZERO_SALT = new Uint8Array(32);
const KEY_CHECK_PLAINTEXT = new Uint8Array(32);
const KEY_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export const encodeBase64 = (bytes: Uint8Array) => {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return stripBase64Padding(btoa(binary));
};

export const decodeBase64 = (text: string) => {
  const standard = stripBase64Padding(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(atob(standard.padEnd(Math.ceil(standard.length / 4) * 4, '=')), (char) => char.charCodeAt(0));
};

const deriveKeys = async (key: Uint8Array<ArrayBuffer>, name: string) => {
  const base = await crypto.subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: ZERO_SALT, info: encoder.encode(name) }, base, 512,
  ));
  const aesBytes = bits.slice(0, 32);
  const hmacBytes = bits.slice(32);
  try {
    const [aes, hmac] = await Promise.all([
      crypto.subtle.importKey('raw', aesBytes, { name: 'AES-CTR' }, false, ['encrypt', 'decrypt']),
      crypto.subtle.importKey('raw', hmacBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']),
    ]);
    return { aes, hmac };
  } finally {
    bits.fill(0);
    aesBytes.fill(0);
    hmacBytes.fill(0);
  }
};

const randomIv = () => {
  const iv = crypto.getRandomValues(new Uint8Array(16));
  iv[8] &= 0x7f;
  return iv;
};

const encryptBytes = async (data: Uint8Array<ArrayBuffer>, key: Uint8Array<ArrayBuffer>, name: string, iv = randomIv()): Promise<EncryptedSecret> => {
  const { aes, hmac } = await deriveKeys(key, name);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CTR', counter: iv, length: 64 }, aes, data));
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', hmac, ciphertext));
  return { iv: encodeBase64(iv), ciphertext: encodeBase64(ciphertext), mac: encodeBase64(mac) };
};

export const encryptSecret = (secret: string, key: Uint8Array<ArrayBuffer>, name: string, iv?: Uint8Array<ArrayBuffer>) =>
  encryptBytes(encoder.encode(secret), key, name, iv);

export const decryptSecret = async (encrypted: EncryptedSecret, key: Uint8Array<ArrayBuffer>, name: string) => {
  const { aes, hmac } = await deriveKeys(key, name);
  const ciphertext = decodeBase64(encrypted.ciphertext);
  if (!await crypto.subtle.verify('HMAC', hmac, decodeBase64(encrypted.mac), ciphertext)) {
    throw new Error(`The secret ${name} does not match this key.`);
  }
  const plain = await crypto.subtle.decrypt({ name: 'AES-CTR', counter: decodeBase64(encrypted.iv), length: 64 }, aes, ciphertext);
  return new TextDecoder().decode(plain);
};

export const calculateKeyCheck = async (key: Uint8Array<ArrayBuffer>, iv?: Uint8Array<ArrayBuffer>) => {
  const { iv: checkIv, mac } = await encryptBytes(KEY_CHECK_PLAINTEXT, key, '', iv);
  return { iv: checkIv, mac };
};

export const checkSecretStorageKey = async (key: Uint8Array<ArrayBuffer>, description: { algorithm?: unknown; iv?: unknown; mac?: unknown }) => {
  if (description.algorithm !== SECRET_STORAGE_ALGORITHM) return false;
  if (typeof description.mac !== 'string' || typeof description.iv !== 'string') return false;
  const { mac } = await calculateKeyCheck(key, decodeBase64(description.iv));
  return mac === stripBase64Padding(description.mac);
};

export const createKeyDescription = async (key: Uint8Array<ArrayBuffer>): Promise<SecretStorageKeyDescription> => ({
  algorithm: SECRET_STORAGE_ALGORITHM,
  ...await calculateKeyCheck(key),
});

export const randomKeyId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((byte) => KEY_ID_ALPHABET[byte % KEY_ID_ALPHABET.length]).join('');
};
