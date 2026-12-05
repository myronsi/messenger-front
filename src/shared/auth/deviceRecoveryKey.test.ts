import { hkdfSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createRecoveryKey, decodeBase32, deriveRecoveryVerifier, deriveSecretStorageKey, encodeBase32, formatRecoveryKey, normalizeRecoveryKey,
  parseRecoveryKey,
} from './deviceRecoveryKey';

const key = Uint8Array.from({ length: 32 }, (_, index) => index);

describe('recovery key made on the device', () => {
  it('encodes RFC 4648 base32 without padding', () => {
    expect(encodeBase32(new TextEncoder().encode('foobar'))).toBe('MZXW6YTBOI');
    expect(encodeBase32(new TextEncoder().encode('f'))).toBe('MY');
    expect(new TextDecoder().decode(decodeBase32('MZXW6YTBOI')!)).toBe('foobar');
    expect(decodeBase32('MZ')).toBeNull();
  });

  it('shows 32 random bytes as 52 characters in groups of four', () => {
    const formatted = formatRecoveryKey(createRecoveryKey());
    expect(formatted).toMatch(/^([A-Z2-7]{4}-){12}[A-Z2-7]{4}$/);
    expect(formatRecoveryKey(key)).toBe('AAAQ-EAYE-AUDA-OCAJ-BIFQ-YDIO-B4IB-CEQT-CQKR-MFYY-DENB-WHA5-DYPQ');
  });

  it('ignores spaces, dashes and case in a typed key', () => {
    expect(normalizeRecoveryKey(' abcd-efgh 2345\n-67qr ')).toBe('ABCDEFGH234567QR');
  });

  it('reads a typed key back and tells device keys from server keys by length', () => {
    const typed = ' aaaq eaye-audaocajbifqydiob4ibceqtcqkrmfyydenbwha5dypq ';
    expect(parseRecoveryKey(typed)).toEqual({ kind: 'device', key });
    expect(parseRecoveryKey('ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567')).toEqual({ kind: 'server', key: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567' });
    expect(parseRecoveryKey('AAAQ-EAYE')).toBeNull();
    expect(parseRecoveryKey('AAAQEAYEAUDAOCAJBIFQYDIOB4IBCEQTCQKRMFYYDENBWHA5DYP1')).toBeNull();
    expect(parseRecoveryKey('AAAQEAYEAUDAOCAJBIFQYDIOB4IBCEQTCQKRMFYYDENBWHA5DYPR')).toBeNull();
  });

  it('derives the login verifier and the secret storage key with HKDF-SHA-256', async () => {
    const expected = (info: string) => Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), info, 32));
    const verifier = await deriveRecoveryVerifier(key);
    expect(verifier).toHaveLength(43);
    expect(verifier).toBe(expected('messenger/recovery/login-verifier/v1').toString('base64url'));
    expect(Buffer.from(await deriveSecretStorageKey(key))).toEqual(expected('messenger/recovery/secret-storage/v1'));
    expect(Buffer.from(await deriveSecretStorageKey(key)).toString('base64url')).not.toBe(verifier);
  });
});
