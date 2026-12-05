import { decodeBase64, encodeBase64 } from './secretStorage';

export const FRANKING_FIELD = 'franking_key';
const FRANKING_KEY_BYTES = 32;
const UNPADDED_32_BYTES = /^[A-Za-z0-9+/]{43}$/;

export const isFrankingKey = (value: unknown): value is string => typeof value === 'string' && UNPADDED_32_BYTES.test(value);

export const createFrankingKey = () => encodeBase64(crypto.getRandomValues(new Uint8Array(FRANKING_KEY_BYTES)));

export const frankingCommitment = async (frankingKey: string, text: string) => {
  const raw = new Uint8Array(decodeBase64(frankingKey));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return encodeBase64(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
};
