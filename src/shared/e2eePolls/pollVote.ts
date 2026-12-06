import { decodeBase64, encodeBase64, openBytes, sealBytes } from '@/shared/lib/secretCipher';

export const VOTE_NAME = 'io.messenger.poll.vote';
export const VOTE_VERSION = 1;
export const VOTE_BYTES = 32;
export const WIRE_BYTES = 80;
const MAX_COUNTER = 0xffffffff;
const MAX_ID = (1n << 64n) - 1n;
const ID = /^\d{1,20}$/;

export interface VotePlain {
  mask: number;
  counter: number;
  voterId: string | null;
}

export const maskOf = (options: number[]) => options.reduce((mask, index) => mask | (1 << index), 0);

export const optionsOf = (mask: number) => Array.from({ length: 16 }, (_, index) => index).filter((index) => (mask & (1 << index)) !== 0);

export const nextCounter = (previous: number | null, now = Date.now()) => Math.min(MAX_COUNTER, Math.max(Math.floor(now / 1000), (previous ?? 0) + 1));

const idValue = (id: string) => {
  if (!ID.test(id) || BigInt(id) > MAX_ID) throw new Error('A voter id must be a 64-bit number.');
  return BigInt(id);
};

export const encodeVote = ({ mask, counter, voterId }: VotePlain) => {
  const bytes = crypto.getRandomValues(new Uint8Array(VOTE_BYTES));
  const view = new DataView(bytes.buffer);
  view.setUint8(0, VOTE_VERSION);
  view.setUint16(1, mask);
  view.setUint32(3, counter);
  if (voterId !== null) view.setBigUint64(7, idValue(voterId));
  return bytes;
};

export const decodeVote = (bytes: Uint8Array, withVoter: boolean): VotePlain | null => {
  if (bytes.length !== VOTE_BYTES || bytes[0] !== VOTE_VERSION) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { mask: view.getUint16(1), counter: view.getUint32(3), voterId: withVoter ? view.getBigUint64(7).toString() : null };
};

export const pollKeyBytes = (pollKey: string) => decodeBase64(pollKey);

export const sealVote = async (pollKey: Uint8Array<ArrayBuffer>, vote: VotePlain) => {
  const { iv, ciphertext, mac } = await sealBytes(encodeVote(vote), pollKey, VOTE_NAME);
  const wire = new Uint8Array(WIRE_BYTES);
  wire.set(iv, 0);
  wire.set(ciphertext, iv.length);
  wire.set(mac, iv.length + ciphertext.length);
  return encodeBase64(wire);
};

export const openVote = async (pollKey: Uint8Array<ArrayBuffer>, ciphertext: string) => {
  let wire: Uint8Array<ArrayBuffer>;
  try {
    wire = decodeBase64(ciphertext);
  } catch {
    return null;
  }
  if (wire.length !== WIRE_BYTES) return null;
  return openBytes({ iv: wire.slice(0, 16), ciphertext: wire.slice(16, 48), mac: wire.slice(48) }, pollKey, VOTE_NAME);
};
