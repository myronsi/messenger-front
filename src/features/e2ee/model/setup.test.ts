import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey, deriveSecretStorageKey } from '@/shared/auth/deviceRecoveryKey';
import { FakeKeyServer, problem } from '../test/fakeKeyServer';
import { fakeLocks, memoryEngines, memoryStoreKeys, serverApi, timers } from '../test/fakeRuntime';
import { createCryptoRuntime, type CryptoRuntime } from './cryptoRuntime';
import type { KeyApi } from './keyApi';
import { checkSecretStorageKey, decryptSecret, type EncryptedSecret } from './secretStorage';
import { markSetupStarted, readInterruptedSetup } from './interruptedSetup';
import { PreviousKeyMismatch, restoreFromPreviousKey } from './previousKey';
import { DEFAULT_KEY_TYPE, isSetupRunning, protectHistory, ReauthAfterRecovery, readProtection, SECRET_NAMES, type SetupStep } from './setup';

const userId = '@0b6a2a9e-3f7e-4c41-9d0b-5d7f3f1e2a10:messenger';
const sessionId = 'a1f4c2d6-0e7b-4b8a-9c3d-6e5f4a3b2c10';
const otherSession = 'c3a6e4d8-2a9d-4dac-9e5f-8a7b6c5d4e32';
const runtimes: CryptoRuntime[] = [];

const device = async (server: FakeKeyServer, deviceId = sessionId) => {
  const engines = memoryEngines();
  const runtime = createCryptoRuntime({
    api: serverApi(server, userId, deviceId), storeKeys: memoryStoreKeys(), lock: fakeLocks().lock, openEngine: engines.open, ...timers(),
  });
  runtimes.push(runtime);
  runtime.start(deviceId);
  await vi.waitFor(() => expect(runtime.getState().status).toBe('ready'));
  const api: Pick<KeyApi, 'send' | 'putAccountData' | 'createBackup' | 'getAccountData' | 'getBackup'> = {
    send: server.senderFor(userId, deviceId),
    putAccountData: async (type, content) => server.putAccountData(userId, deviceId, type, content),
    createBackup: async (algorithm, authData) => server.createBackup(userId, deviceId, algorithm, authData),
    getAccountData: async (type) => server.getAccountData(userId, type),
    getBackup: async () => {
      const backup = server.backups.get(userId);
      return backup ? { ...backup, count: 0, etag: '0' } : null;
    },
  };
  return { runtime, api, engines };
};

describe('history protection setup', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  it('bootstraps cross-signing, creates a signed backup and stores every secret under the recovery key', async () => {
    const server = new FakeKeyServer();
    const { runtime, api } = await device(server);
    const recoveryKey = createRecoveryKey();
    const steps: SetupStep[] = [];
    const reauth = vi.fn(async () => undefined);

    await protectHistory({ runtime, api, reauth }, recoveryKey, (step) => steps.push(step));

    expect(steps).toEqual(['cross-signing', 'backup', 'secret-storage', 'done']);
    expect(reauth).not.toHaveBeenCalled();
    expect(Object.keys(server.signingKeys(userId)).sort()).toEqual(['master', 'self_signing', 'user_signing']);
    const backup = server.backups.get(userId)!;
    expect(backup.algorithm).toBe('m.megolm_backup.v1.curve25519-aes-sha2');
    expect(Object.keys((backup.auth_data.signatures as Record<string, object>)[userId])).toHaveLength(2);

    const storageKey = await deriveSecretStorageKey(recoveryKey);
    const keyId = (server.getAccountData(userId, DEFAULT_KEY_TYPE) as { key: string }).key;
    await expect(checkSecretStorageKey(storageKey, server.getAccountData(userId, `m.secret_storage.key.${keyId}`)!)).resolves.toBe(true);
    const read = async (name: string) => {
      const stored = server.getAccountData(userId, name) as { encrypted: Record<string, EncryptedSecret> };
      return decryptSecret(stored.encrypted[keyId], storageKey, name);
    };
    const seeds = await runtime.use((engine) => engine.exportCrossSigning());
    expect(await read(SECRET_NAMES.master)).toBe(seeds!.master);
    expect(await read(SECRET_NAMES.selfSigning)).toBe(seeds!.selfSigning);
    expect(await read(SECRET_NAMES.userSigning)).toBe(seeds!.userSigning);
    expect(await read(SECRET_NAMES.backup)).toMatch(/^[A-Za-z0-9+/]{43}$/);
    await expect(readProtection({ runtime, api })).resolves.toBe('on');
  });

  it('asks for re-auth once when it replaces keys that exist and then finishes', async () => {
    const server = new FakeKeyServer();
    const first = await device(server, otherSession);
    await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => undefined }, createRecoveryKey());
    const second = await device(server);
    await expect(readProtection(second)).resolves.toBe('other-device');
    const reauth = vi.fn(async () => { server.reauth(sessionId); });

    await protectHistory({ runtime: second.runtime, api: second.api, reauth }, createRecoveryKey());

    expect(reauth).toHaveBeenCalledTimes(1);
    expect(server.backups.get(userId)!.version).toBe('2');
    await expect(readProtection(second)).resolves.toBe('on');
    await expect(readProtection(first)).resolves.toBe('other-device');
  });

  it('stops when re-auth is refused and leaves the old secret storage in place', async () => {
    const server = new FakeKeyServer();
    const first = await device(server, otherSession);
    await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => undefined }, createRecoveryKey());
    const keyId = server.getAccountData(userId, DEFAULT_KEY_TYPE);
    const second = await device(server);

    await expect(protectHistory({ runtime: second.runtime, api: second.api, reauth: async () => { throw new Error('cancelled'); } }, createRecoveryKey()))
      .rejects.toThrow('cancelled');

    expect(server.getAccountData(userId, DEFAULT_KEY_TYPE)).toEqual(keyId);
    expect(server.backups.get(userId)!.version).toBe('1');
  });
  it('runs one setup at a time per runtime and hands a second call the running one', async () => {
    const server = new FakeKeyServer();
    const { runtime, api } = await device(server);
    const createBackup = vi.spyOn(api, 'createBackup');
    const reauth = async () => { server.reauth(sessionId); };

    const first = protectHistory({ runtime, api, reauth }, createRecoveryKey());
    const second = protectHistory({ runtime, api, reauth }, createRecoveryKey());

    expect(second).toBe(first);
    await first;
    expect(createBackup).toHaveBeenCalledTimes(1);
    await expect(readProtection({ runtime, api })).resolves.toBe('on');
    const next = protectHistory({ runtime, api, reauth }, createRecoveryKey());
    expect(next).not.toBe(first);
    await next;
  });

  it('keeps one secret storage key id across retries and later setups', async () => {
    const server = new FakeKeyServer();
    const { runtime, api } = await device(server);
    const keyIds = () => [...(server.accountData.get(userId)?.keys() ?? [])].filter((type) => type.startsWith('m.secret_storage.key.'));
    const flaky = { ...api, putAccountData: vi.fn(api.putAccountData).mockRejectedValueOnce(new TypeError('Failed to fetch')) };
    const reauth = async () => { server.reauth(sessionId); };

    await expect(protectHistory({ runtime, api: flaky, reauth }, createRecoveryKey(), undefined, 'pending-key-id')).rejects.toThrow('Failed to fetch');
    await protectHistory({ runtime, api, reauth }, createRecoveryKey(), undefined, 'pending-key-id');
    await protectHistory({ runtime, api, reauth }, createRecoveryKey(), undefined, 'another-pending-id');

    expect(keyIds()).toEqual(['m.secret_storage.key.pending-key-id']);
    expect(server.getAccountData(userId, DEFAULT_KEY_TYPE)).toEqual({ key: 'pending-key-id' });
    await expect(readProtection({ runtime, api })).resolves.toBe('on');
  });

  it('waits for re-auth outside the crypto queue, so sync goes on and the runtime can stop', async () => {
    const server = new FakeKeyServer();
    const first = await device(server, otherSession);
    await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => undefined }, createRecoveryKey());
    const second = await device(server);
    const reauth = vi.fn(() => new Promise<void>(() => undefined));

    const setup = protectHistory({ runtime: second.runtime, api: second.api, reauth }, createRecoveryKey());
    setup.catch(() => undefined);
    await vi.waitFor(() => expect(reauth).toHaveBeenCalled());

    await expect(second.runtime.use(async () => 'free')).resolves.toBe('free');
    await second.runtime.stop();
    expect(second.runtime.getState().status).toBe('stopped');

    second.runtime.start(sessionId);
    await vi.waitFor(() => expect(second.runtime.getState().status).toBe('ready'));
    expect(isSetupRunning(second.runtime)).toBe(false);
    const next = protectHistory({ runtime: second.runtime, api: second.api, reauth: async () => { server.reauth(sessionId); } }, createRecoveryKey());
    expect(next).not.toBe(setup);
    await next;
    await expect(readProtection(second)).resolves.toBe('on');
  });

  it('tells the 24-hour wait after an account recovery apart from other re-auth failures', async () => {
    const server = new FakeKeyServer();
    const first = await device(server, otherSession);
    await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => undefined }, createRecoveryKey());
    const second = await device(server);

    await expect(protectHistory({ runtime: second.runtime, api: second.api, reauth: async () => { throw problem(409, 'conflict'); } }, createRecoveryKey()))
      .rejects.toBeInstanceOf(ReauthAfterRecovery);
  });

  const readSeeds = async (server: FakeKeyServer, recoveryKey: Uint8Array<ArrayBuffer>) => {
    const storageKey = await deriveSecretStorageKey(recoveryKey);
    const keyId = (server.getAccountData(userId, DEFAULT_KEY_TYPE) as { key: string }).key;
    const read = (name: string) => {
      const stored = server.getAccountData(userId, name) as { encrypted: Record<string, EncryptedSecret> };
      return decryptSecret(stored.encrypted[keyId], storageKey, name);
    };
    return { master: await read(SECRET_NAMES.master), backup: await read(SECRET_NAMES.backup) };
  };

  it('keeps the cross-signing keys and the backup of this device when it sets up again', async () => {
    const server = new FakeKeyServer();
    const { runtime, api } = await device(server);
    const reauth = async () => { server.reauth(sessionId); };
    const firstKey = createRecoveryKey();
    await protectHistory({ runtime, api, reauth }, firstKey);
    const master = server.signingKeys(userId).master;
    const before = await readSeeds(server, firstKey);
    const send = vi.spyOn(api, 'send');
    const createBackup = vi.spyOn(api, 'createBackup');

    const secondKey = createRecoveryKey();
    await protectHistory({ runtime, api, reauth }, secondKey);

    expect(server.signingKeys(userId).master).toEqual(master);
    expect(send.mock.calls.some(([call]) => call.kind === 'signing-keys-upload')).toBe(false);
    expect(createBackup).not.toHaveBeenCalled();
    expect(server.backups.get(userId)!.version).toBe('1');
    expect(await readSeeds(server, secondKey)).toEqual(before);
    await expect(readProtection({ runtime, api })).resolves.toBe('on');
  });

  it('finds a setup that stopped after the recovery key changed and finishes it with the same keys', async () => {
    const server = new FakeKeyServer();
    const { runtime, api } = await device(server);
    const reauth = async () => { server.reauth(sessionId); };
    const firstKey = createRecoveryKey();
    await protectHistory({ runtime, api, reauth }, firstKey);
    const master = server.signingKeys(userId).master;
    const before = await readSeeds(server, firstKey);
    const appUser = '42';

    const marker = await markSetupStarted(api, appUser, 'pending-key-id');
    const newKey = createRecoveryKey();
    const cut = { ...api, putAccountData: vi.fn(api.putAccountData).mockRejectedValueOnce(new TypeError('Failed to fetch')) };
    await expect(protectHistory({ runtime, api: cut, reauth }, newKey, undefined, marker.pendingKeyId)).rejects.toThrow('Failed to fetch');
    await expect(readInterruptedSetup(api, appUser)).resolves.toEqual(marker);
    await expect(readInterruptedSetup(api, '43')).resolves.toBeNull();

    await protectHistory({ runtime, api, reauth }, newKey, undefined, marker.pendingKeyId);

    await expect(readInterruptedSetup(api, appUser)).resolves.toBeNull();
    expect(localStorage.getItem(`e2ee-setup-pending:${appUser}`)).toBeNull();
    expect(server.signingKeys(userId).master).toEqual(master);
    expect(await readSeeds(server, newKey)).toEqual(before);
  });

  it('moves the secrets of the previous key to the new key on a device that lost its own keys', async () => {
    const server = new FakeKeyServer();
    const first = await device(server, otherSession);
    const previousKey = createRecoveryKey();
    await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => undefined }, previousKey);
    const master = server.signingKeys(userId).master;
    const before = await readSeeds(server, previousKey);
    const second = await device(server);
    await vi.waitFor(async () => expect(await second.runtime.use((engine, id) => engine.keptCrossSigning(id))).toBeNull());

    await expect(restoreFromPreviousKey(second, createRecoveryKey())).rejects.toBeInstanceOf(PreviousKeyMismatch);
    const restored = await restoreFromPreviousKey(second, previousKey);
    expect(Object.keys(restored).sort()).toEqual(['backup', 'crossSigning']);
    const newKey = createRecoveryKey();
    const createBackup = vi.spyOn(second.api, 'createBackup');
    await protectHistory({ runtime: second.runtime, api: second.api, reauth: async () => { server.reauth(sessionId); } }, newKey);

    expect(server.signingKeys(userId).master).toEqual(master);
    expect(createBackup).not.toHaveBeenCalled();
    expect(await readSeeds(server, newKey)).toEqual(before);
    await expect(readProtection(second)).resolves.toBe('on');
  });
});
