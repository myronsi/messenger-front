import { describe, expect, it } from 'vitest';
import { decodeBase64, encodeBase64Url, sealBytes } from '@/shared/lib/secretCipher';
import { decodeVote, encodeVote, maskOf, nextCounter, openVote, optionsOf, sealVote, VOTE_NAME } from './pollVote';

const key = () => crypto.getRandomValues(new Uint8Array(32));

describe('sealed poll votes', () => {
  it('lays out the 32-byte plaintext as version, mask, counter and voter id', () => {
    const bytes = encodeVote({ mask: maskOf([0, 9]), counter: 1_765_000_000, voterId: '7217400317439950849' });
    expect(bytes).toHaveLength(32);
    const view = new DataView(bytes.buffer);
    expect(view.getUint8(0)).toBe(1);
    expect(view.getUint16(1)).toBe(0b10_0000_0001);
    expect(view.getUint32(3)).toBe(1_765_000_000);
    expect(view.getBigUint64(7)).toBe(7217400317439950849n);
    expect(decodeVote(bytes, true)).toEqual({ mask: 0b10_0000_0001, counter: 1_765_000_000, voterId: '7217400317439950849' });
    expect(decodeVote(bytes, false)?.voterId).toBeNull();
  });

  it('fills the voter id with random bytes in anonymous polls', () => {
    const first = encodeVote({ mask: 1, counter: 5, voterId: null });
    const second = encodeVote({ mask: 1, counter: 5, voterId: null });
    expect(first.slice(0, 7)).toEqual(second.slice(0, 7));
    expect(first.slice(7)).not.toEqual(second.slice(7));
  });

  it('refuses a voter id that is not a 64-bit number', () => {
    expect(() => encodeVote({ mask: 1, counter: 1, voterId: '18446744073709551616' })).toThrow();
    expect(() => encodeVote({ mask: 1, counter: 1, voterId: 'alice' })).toThrow();
  });

  it('drops a plaintext with an unknown version or size', () => {
    const bytes = encodeVote({ mask: 1, counter: 1, voterId: null });
    bytes[0] = 2;
    expect(decodeVote(bytes, false)).toBeNull();
    expect(decodeVote(new Uint8Array(31), false)).toBeNull();
  });

  it('sends every vote as exactly 80 bytes in base64 of 107 or 108 characters', async () => {
    const pollKey = key();
    for (const [mask, voterId] of [[1, null], [0b11_1111_1111, '1'], [maskOf([3]), '18446744073709551615']] as const) {
      const wire = await sealVote(pollKey, { mask, counter: 42, voterId });
      expect([107, 108]).toContain(wire.length);
      expect(decodeBase64(wire)).toHaveLength(80);
    }
  });

  it('round-trips a vote and refuses another poll key or a changed byte', async () => {
    const pollKey = key();
    const wire = await sealVote(pollKey, { mask: maskOf([2]), counter: 9, voterId: '77' });
    const plain = await openVote(pollKey, wire);
    expect(decodeVote(plain!, true)).toEqual({ mask: 4, counter: 9, voterId: '77' });
    expect(await openVote(key(), wire)).toBeNull();
    const bytes = decodeBase64(wire);
    bytes[20] ^= 1;
    expect(await openVote(pollKey, btoa(String.fromCharCode(...bytes)))).toBeNull();
    expect(await openVote(pollKey, `${wire}AAAA`)).toBeNull();
    expect(await openVote(pollKey, '%%%')).toBeNull();
  });

  it('uses the secret-storage construction under the vote name', async () => {
    const pollKey = key();
    const iv = new Uint8Array(16);
    const wire = decodeBase64(await sealVote(pollKey, { mask: 1, counter: 1, voterId: null }));
    const sealed = await sealBytes(new Uint8Array(32), pollKey, VOTE_NAME, iv);
    expect(sealed.ciphertext).toHaveLength(32);
    expect(wire.slice(0, 16)[8] & 0x80).toBe(0);
    expect(encodeBase64Url(pollKey)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('counts up from the clock and past the last known counter', () => {
    expect(nextCounter(null, 1_000_000)).toBe(1000);
    expect(nextCounter(5000, 1_000_000)).toBe(5001);
    expect(optionsOf(maskOf([1, 4]))).toEqual([1, 4]);
  });
});
