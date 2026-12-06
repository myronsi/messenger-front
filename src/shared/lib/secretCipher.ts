import { stripBase64Padding } from '@/shared/auth/deviceRecoveryKey';

export interface EncryptedSecret {
  iv: string;
  ciphertext: string;
  mac: string;
}

export interface SealedBytes {
  iv: Uint8Array<ArrayBuffer>;
  ciphertext: Uint8Array<ArrayBuffer>;
  mac: Uint8Array<ArrayBuffer>;
}

const encoder = new TextEncoder();
const ZERO_SALT = new Uint8Array(32);

export const encodeBase64 = (bytes: Uint8Array) => {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return stripBase64Padding(btoa(binary));
};

export const encodeBase64Url = (bytes: Uint8Array) => encodeBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_');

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

export const sealBytes = async (data: Uint8Array<ArrayBuffer>, key: Uint8Array<ArrayBuffer>, name: string, iv = randomIv()): Promise<SealedBytes> => {
  const { aes, hmac } = await deriveKeys(key, name);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CTR', counter: iv, length: 64 }, aes, data));
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', hmac, ciphertext));
  return { iv, ciphertext, mac };
};

export const openBytes = async ({ iv, ciphertext, mac }: SealedBytes, key: Uint8Array<ArrayBuffer>, name: string) => {
  const { aes, hmac } = await deriveKeys(key, name);
  if (!await crypto.subtle.verify('HMAC', hmac, mac, ciphertext)) return null;
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CTR', counter: iv, length: 64 }, aes, ciphertext));
};

export const encryptBytes = async (
  data: Uint8Array<ArrayBuffer>, key: Uint8Array<ArrayBuffer>, name: string, iv?: Uint8Array<ArrayBuffer>,
): Promise<EncryptedSecret> => {
  const sealed = await sealBytes(data, key, name, iv);
  return { iv: encodeBase64(sealed.iv), ciphertext: encodeBase64(sealed.ciphertext), mac: encodeBase64(sealed.mac) };
};

export const encryptSecret = (secret: string, key: Uint8Array<ArrayBuffer>, name: string, iv?: Uint8Array<ArrayBuffer>) =>
  encryptBytes(encoder.encode(secret), key, name, iv);

export const decryptSecret = async (encrypted: EncryptedSecret, key: Uint8Array<ArrayBuffer>, name: string) => {
  const plain = await openBytes({
    iv: decodeBase64(encrypted.iv), ciphertext: decodeBase64(encrypted.ciphertext), mac: decodeBase64(encrypted.mac),
  }, key, name);
  if (!plain) throw new Error(`The secret ${name} does not match this key.`);
  return new TextDecoder().decode(plain);
};
