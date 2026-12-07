import { decodeBase64, encryptBytes } from '@/shared/lib/secretCipher';

export { decodeBase64, decryptSecret, encodeBase64, encryptSecret, type EncryptedSecret } from '@/shared/lib/secretCipher';

export const SECRET_STORAGE_ALGORITHM = 'm.secret_storage.v1.aes-hmac-sha2';

export interface SecretStorageKeyDescription {
  algorithm: typeof SECRET_STORAGE_ALGORITHM;
  name?: string;
  iv: string;
  mac: string;
}

const KEY_CHECK_PLAINTEXT = new Uint8Array(32);
const KEY_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export const calculateKeyCheck = async (key: Uint8Array<ArrayBuffer>, iv?: Uint8Array<ArrayBuffer>) => {
  const { iv: checkIv, mac } = await encryptBytes(KEY_CHECK_PLAINTEXT, key, '', iv);
  return { iv: checkIv, mac };
};

const sameBytes = (a: Uint8Array, b: Uint8Array) => {
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return difference === 0;
};

export const checkSecretStorageKey = async (key: Uint8Array<ArrayBuffer>, description: { algorithm?: unknown; iv?: unknown; mac?: unknown }) => {
  if (description.algorithm !== SECRET_STORAGE_ALGORITHM) return false;
  if (typeof description.mac !== 'string' || typeof description.iv !== 'string') return false;
  try {
    const { mac } = await calculateKeyCheck(key, decodeBase64(description.iv));
    return sameBytes(decodeBase64(mac), decodeBase64(description.mac));
  } catch {
    return false;
  }
};

export const createKeyDescription = async (key: Uint8Array<ArrayBuffer>): Promise<SecretStorageKeyDescription> => ({
  algorithm: SECRET_STORAGE_ALGORITHM,
  ...await calculateKeyCheck(key),
});

export const randomKeyId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((byte) => KEY_ID_ALPHABET[byte % KEY_ID_ALPHABET.length]).join('');
};
