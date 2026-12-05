import { createCipheriv, createHmac, hkdfSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  calculateKeyCheck, checkSecretStorageKey, createKeyDescription, decodeBase64, decryptSecret, encryptSecret, randomKeyId,
} from './secretStorage';

const key = Uint8Array.from({ length: 32 }, (_, index) => index);
const iv = Uint8Array.from({ length: 16 }, (_, index) => (index * 17) & 0x7f);
const plaintext = Buffer.from('demo secret for the test').toString('base64');
const name = 'm.cross_signing.master';

const matrixJsSdk = {
  secret: {
    iv: 'ABEiM0RVZncIGSo7TF1ufw==',
    ciphertext: 'lHpibz/JOq0lAAF9xsrdVDbO+qsPqblviNzhzlIBh0Y=',
    mac: 'JjJG3EkrieFA6TfOqNm7PJHmoI4fW5DHddTDTbbgVQc=',
  },
  keyCheckMac: '9p2CyUJzAl9YqKgb7PEviYAYpKGoVJhG4YldmEsYcaM=',
  zeroKeyEmptyMac: 'XjUOSoMCfOczrBl8Ex3YLoUyDCmDRenxMx0F4jwWChQ=',
};

const unpadded = (value: string) => value.replace(/=+$/, '');

const nodeEncrypt = (plain: Buffer, secretName: string) => {
  const okm = Buffer.from(hkdfSync('sha256', key, Buffer.alloc(32), secretName, 64));
  const cipher = createCipheriv('aes-256-ctr', okm.subarray(0, 32), iv);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const mac = createHmac('sha256', okm.subarray(32)).update(ciphertext).digest();
  return { ciphertext: ciphertext.toString('base64'), mac: mac.toString('base64') };
};

describe('m.secret_storage.v1.aes-hmac-sha2', () => {
  it('matches the output of matrix-js-sdk 45.2.0 for a fixed key and iv', async () => {
    const encrypted = await encryptSecret(plaintext, key, name, iv);
    expect(encrypted).toEqual({
      iv: unpadded(matrixJsSdk.secret.iv), ciphertext: unpadded(matrixJsSdk.secret.ciphertext), mac: unpadded(matrixJsSdk.secret.mac),
    });
  });

  it('matches an independent implementation with Node crypto', async () => {
    const encrypted = await encryptSecret(plaintext, key, name, iv);
    const expected = nodeEncrypt(Buffer.from(plaintext), name);
    expect(encrypted.ciphertext).toBe(unpadded(expected.ciphertext));
    expect(encrypted.mac).toBe(unpadded(expected.mac));
  });

  it('computes the key check over 32 zero bytes with an empty secret name', async () => {
    const check = await calculateKeyCheck(key, iv);
    expect(check.mac).toBe(unpadded(matrixJsSdk.keyCheckMac));
    expect(check.mac).toBe(unpadded(nodeEncrypt(Buffer.alloc(32), '').mac));
  });

  it('decrypts what matrix-js-sdk wrote with padded base64', async () => {
    await expect(decryptSecret(matrixJsSdk.secret, key, name)).resolves.toBe(plaintext);
    const empty = { iv: 'AAAAAAAAAAAAAAAAAAAAAA==', ciphertext: '', mac: matrixJsSdk.zeroKeyEmptyMac };
    await expect(decryptSecret(empty, new Uint8Array(32), '')).resolves.toBe('');
  });

  it('refuses another key, another secret name and a changed ciphertext', async () => {
    const encrypted = await encryptSecret(plaintext, key, name);
    const other = Uint8Array.from(key, (byte) => byte ^ 1);
    await expect(decryptSecret(encrypted, other, name)).rejects.toThrow();
    await expect(decryptSecret(encrypted, key, 'm.cross_signing.self_signing')).rejects.toThrow();
    const bytes = decodeBase64(encrypted.ciphertext);
    bytes[0] ^= 1;
    await expect(decryptSecret({ ...encrypted, ciphertext: btoa(String.fromCharCode(...bytes)) }, key, name)).rejects.toThrow();
  });

  it('clears bit 63 of every random iv so the 64-bit counter cannot wrap', async () => {
    for (let run = 0; run < 32; run += 1) {
      const { iv: random } = await encryptSecret(plaintext, key, name);
      expect(decodeBase64(random)[8] & 0x80).toBe(0);
    }
  });

  it('describes a key that checks only against itself', async () => {
    const description = await createKeyDescription(key);
    expect(description.algorithm).toBe('m.secret_storage.v1.aes-hmac-sha2');
    await expect(checkSecretStorageKey(key, description)).resolves.toBe(true);
    await expect(checkSecretStorageKey(new Uint8Array(32), description)).resolves.toBe(false);
    await expect(checkSecretStorageKey(key, { ...description, mac: `${description.mac}=` })).resolves.toBe(true);
    expect(randomKeyId()).toMatch(/^[A-Za-z0-9]{32}$/);
  });
});
