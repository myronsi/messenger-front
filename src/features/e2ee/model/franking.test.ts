import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decodeBase64 } from './secretStorage';
import { createFrankingKey, frankingCommitment, isFrankingKey } from './franking';

describe('franking', () => {
  it('draws a fresh 32-byte key as unpadded base64 each time', () => {
    const first = createFrankingKey();
    const second = createFrankingKey();

    expect(isFrankingKey(first)).toBe(true);
    expect(decodeBase64(first)).toHaveLength(32);
    expect(first).not.toBe(second);
  });

  it('commits with HMAC-SHA-256 over the exact text, as unpadded base64', async () => {
    const key = createFrankingKey();
    const text = 'Grüße 👋 @ben';
    const expected = createHmac('sha256', Buffer.from(decodeBase64(key))).update(text, 'utf8').digest('base64').replace(/=+$/, '');

    const commitment = await frankingCommitment(key, text);

    expect(commitment).toBe(expected);
    expect(commitment).toMatch(/^[A-Za-z0-9+/]{43}$/);
    expect(await frankingCommitment(key, `${text} `)).not.toBe(commitment);
  });

  it('gives the same commitment as the server for its test vector', async () => {
    expect(await frankingCommitment('ZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmY', 'hello')).toBe('7FuV8jasSCZ9iyJSvBZqiedjdJ2roGc22DEXbWflMVo');
  });

  it('accepts only 43-character unpadded keys', () => {
    expect(isFrankingKey(`${'A'.repeat(43)}=`)).toBe(false);
    expect(isFrankingKey('A'.repeat(42))).toBe(false);
    expect(isFrankingKey(7)).toBe(false);
  });
});
