import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { HISTORY_UNLOCK_PRF_SALT } from '@/shared/auth/historyUnlockPrf';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, otherSession, readSeeds, runtimes, userId } from '../test/setupDevice';
import {
  createPrfSalt, derivePasskeyStorageKey, enrollCreatedPasskey, enrollPasskeyUnlock,
  HistoryNotProtectedHere, listPasskeyUnlocks, PasskeyOpensNothing, PasskeyWithoutPrf,
  removePasskeyUnlock, unlockWithPasskey, type PasskeyCredentials,
} from './passkeyUnlock';
import { checkSecretStorageKey, decodeBase64, decryptSecret, type EncryptedSecret } from './secretStorage';
import { DEFAULT_KEY_TYPE, protectHistory, SECRET_NAMES } from './setup';
import { unlockWithRecoveryKey } from './unlockDevice';

const PRF_OUTPUT = Uint8Array.from({ length: 32 }, (_, index) => index);
const OTHER_OUTPUT = Uint8Array.from({ length: 32 }, (_, index) => 255 - index);
const CREDENTIAL = Uint8Array.from([7, 7, 7, 1, 2, 3]);
const CREDENTIAL_ID = 'BwcHAQID';
const SECRETS = [SECRET_NAMES.master, SECRET_NAMES.selfSigning, SECRET_NAMES.userSigning, SECRET_NAMES.backup];

const fakePasskey = (output: Uint8Array | null, rawId = CREDENTIAL) => {
  const handed: Uint8Array[] = [];
  const get = vi.fn(async (options?: CredentialRequestOptions) => {
    expect(options?.publicKey?.userVerification).toBe('required');
    const first = output ? new Uint8Array(output).buffer : null;
    if (first) handed.push(new Uint8Array(first));
    return {
      rawId: rawId.buffer.slice(0),
      getClientExtensionResults: () => (first ? { prf: { results: { first } } } : {}),
    } as unknown as PublicKeyCredential;
  });
  return { credentials: { get } as PasskeyCredentials, get, handed };
};

const storedSecret = (server: FakeKeyServer, name: string) =>
  (server.getAccountData(userId, name) as { encrypted: Record<string, EncryptedSecret> }).encrypted;

const protectedDevice = async () => {
  const server = new FakeKeyServer();
  const first = await device(server, otherSession);
  const recoveryKey = createRecoveryKey();
  await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => { server.reauth(otherSession); } }, recoveryKey);
  server.reauth(otherSession);
  return { server, first, recoveryKey };
};

describe('passkey unlock', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  it('derives the storage key and its key check from a fixed PRF output', async () => {
    const key = await derivePasskeyStorageKey(new Uint8Array(PRF_OUTPUT));
    expect([...key].map((byte) => byte.toString(16).padStart(2, '0')).join(''))
      .toBe('e4cf23bee2ebc7dee195f849a4d0c52e5d1b15deb341b0eaaaaa88bb472e5ebb');
    const description = { algorithm: 'm.secret_storage.v1.aes-hmac-sha2', iv: 'EBESExQVFhcYGRobHB0eHw', mac: 'EGr/xpJ0KfFMGjLziKGXCRwngjjNXsAFPCoYssVVKqM' };
    await expect(checkSecretStorageKey(key, description)).resolves.toBe(true);
    await expect(checkSecretStorageKey(await derivePasskeyStorageKey(new Uint8Array(OTHER_OUTPUT)), description)).resolves.toBe(false);
  });

  it('adds a second key that opens all four secrets and keeps the recovery key as the default', async () => {
    const { server, first, recoveryKey } = await protectedDevice();
    const defaultBefore = server.getAccountData(userId, DEFAULT_KEY_TYPE);
    const passkey = fakePasskey(PRF_OUTPUT);

    const keyId = await enrollPasskeyUnlock({ ...first, credentials: passkey.credentials }, [CREDENTIAL_ID]);

    expect(server.getAccountData(userId, DEFAULT_KEY_TYPE)).toEqual(defaultBefore);
    const description = server.getAccountData(userId, `m.secret_storage.key.${keyId}`) as { passkey: { credential_id: string; prf_salt: string } };
    expect(description.passkey.credential_id).toBe(CREDENTIAL_ID);
    expect([...decodeBase64(description.passkey.prf_salt)]).toEqual([...HISTORY_UNLOCK_PRF_SALT]);
    const request = passkey.get.mock.calls[0][0]?.publicKey;
    expect(new Uint8Array(request?.extensions?.prf?.eval?.first as ArrayBuffer)).toEqual(decodeBase64(description.passkey.prf_salt));
    const passkeyStorageKey = await derivePasskeyStorageKey(new Uint8Array(PRF_OUTPUT));
    const recoveryKeyId = (defaultBefore as { key: string }).key;
    for (const name of SECRETS) {
      const encrypted = storedSecret(server, name);
      expect(Object.keys(encrypted).sort()).toEqual([keyId, recoveryKeyId].sort());
      await expect(decryptSecret(encrypted[keyId], passkeyStorageKey, name)).resolves.toBeTruthy();
    }
    expect((await readSeeds(server, recoveryKey)).master).toBeTruthy();
    await expect(listPasskeyUnlocks(first.api)).resolves.toEqual([expect.objectContaining({ keyId, credentialId: CREDENTIAL_ID })]);
  });

  it('writes nothing when the passkey gives no PRF result', async () => {
    const { server, first } = await protectedDevice();
    const before = structuredClone([...server.accountData.get(userId)!]);
    await expect(enrollPasskeyUnlock({ ...first, credentials: fakePasskey(null).credentials }, [CREDENTIAL_ID]))
      .rejects.toBeInstanceOf(PasskeyWithoutPrf);
    expect([...server.accountData.get(userId)!]).toEqual(before);
  });

  it('refuses to enroll on a device that does not hold the keys', async () => {
    const { server } = await protectedDevice();
    const second = await device(server);
    const passkey = fakePasskey(PRF_OUTPUT);
    await expect(enrollPasskeyUnlock({ ...second, credentials: passkey.credentials }, [CREDENTIAL_ID]))
      .rejects.toBeInstanceOf(HistoryNotProtectedHere);
    expect(passkey.get).not.toHaveBeenCalled();
  });

  it('unlocks a new device like a typed recovery key and wipes the key material', async () => {
    const { server, first } = await protectedDevice();
    await enrollPasskeyUnlock({ ...first, credentials: fakePasskey(PRF_OUTPUT).credentials }, [CREDENTIAL_ID]);
    const second = await device(server);
    await expect(second.runtime.use((engine, id) => engine.keptCrossSigning(id))).resolves.toBeNull();
    const imported: Uint8Array[] = [];
    const importKey = crypto.subtle.importKey.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'importKey').mockImplementation(((format: KeyFormat, data: BufferSource, ...rest: unknown[]) => {
      if (format === 'raw' && data instanceof Uint8Array) imported.push(data);
      return (importKey as (...args: unknown[]) => Promise<CryptoKey>)(format, data, ...rest);
    }) as typeof crypto.subtle.importKey);
    const passkey = fakePasskey(PRF_OUTPUT);

    const restored = await unlockWithPasskey({ ...second, credentials: passkey.credentials });

    expect(Object.keys(restored).sort()).toEqual(['backup', 'crossSigning']);
    await expect(second.runtime.use((engine, id) => engine.keptCrossSigning(id))).resolves.not.toBeNull();
    const request = passkey.get.mock.calls[0][0]?.publicKey;
    expect(request?.allowCredentials?.map((allowed) => new Uint8Array(allowed.id as ArrayBuffer))).toEqual([CREDENTIAL]);
    expect(Object.keys(request?.extensions?.prf?.evalByCredential ?? {})).toEqual([CREDENTIAL_ID]);
    expect(imported.length).toBeGreaterThan(0);
    expect(imported.every((bytes) => bytes.every((byte) => byte === 0))).toBe(true);
  });

  it('adds a passkey from its creation ceremony that unlocks a new device without asking it again', async () => {
    const { server, first } = await protectedDevice();
    const salt = createPrfSalt();
    const output = new Uint8Array(PRF_OUTPUT);
    const passkey = fakePasskey(PRF_OUTPUT);

    const keyId = await enrollCreatedPasskey({ ...first, credentials: passkey.credentials }, CREDENTIAL_ID, salt, output);

    expect(passkey.get).not.toHaveBeenCalled();
    expect(output.every((byte) => byte === 0)).toBe(true);
    const description = server.getAccountData(userId, `m.secret_storage.key.${keyId}`) as { passkey: { credential_id: string; prf_salt: string } };
    expect(description.passkey).toEqual({ credential_id: CREDENTIAL_ID, prf_salt: expect.any(String) });
    expect([...decodeBase64(description.passkey.prf_salt)]).toEqual([...HISTORY_UNLOCK_PRF_SALT]);
    const second = await device(server);
    await expect(unlockWithPasskey({ ...second, credentials: fakePasskey(PRF_OUTPUT).credentials })).resolves.toBeTruthy();
    await expect(second.runtime.use((engine, id) => engine.keptCrossSigning(id))).resolves.not.toBeNull();
  });

  it('refuses a creation result made with another salt and wipes it', async () => {
    const { first } = await protectedDevice();
    const output = new Uint8Array(PRF_OUTPUT);
    await expect(enrollCreatedPasskey(first, CREDENTIAL_ID, new Uint8Array(32).fill(4), output)).rejects.toBeInstanceOf(PasskeyOpensNothing);
    expect(output.every((byte) => byte === 0)).toBe(true);
    await expect(listPasskeyUnlocks(first.api)).resolves.toEqual([]);
  });

  it('opens nothing with a passkey whose PRF output does not match', async () => {
    const { server, first } = await protectedDevice();
    await enrollPasskeyUnlock({ ...first, credentials: fakePasskey(PRF_OUTPUT).credentials }, [CREDENTIAL_ID]);
    const second = await device(server);
    await expect(unlockWithPasskey({ ...second, credentials: fakePasskey(OTHER_OUTPUT).credentials })).rejects.toBeInstanceOf(PasskeyOpensNothing);
    await expect(second.runtime.use((engine, id) => engine.keptCrossSigning(id))).resolves.toBeNull();
  });

  it('removes the passkey key and its entries while the recovery key keeps working', async () => {
    const { server, first, recoveryKey } = await protectedDevice();
    const keyId = await enrollPasskeyUnlock({ ...first, credentials: fakePasskey(PRF_OUTPUT).credentials }, [CREDENTIAL_ID]);

    await removePasskeyUnlock(first.api, keyId);

    expect(server.getAccountData(userId, `m.secret_storage.key.${keyId}`)).toEqual({});
    for (const name of SECRETS) expect(Object.keys(storedSecret(server, name))).not.toContain(keyId);
    await expect(listPasskeyUnlocks(first.api)).resolves.toEqual([]);
    const second = await device(server);
    await expect(unlockWithRecoveryKey(second, recoveryKey)).resolves.toEqual(
      expect.objectContaining({ crossSigning: expect.anything(), backup: expect.anything() }),
    );
  });
});
