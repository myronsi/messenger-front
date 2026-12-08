import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey, deriveSecretStorageKey } from '@/shared/auth/deviceRecoveryKey';
import { FakeKeyServer, problem } from '../test/fakeKeyServer';
import { device, otherSession, readSeeds, runtimes, sessionId, userId } from '../test/setupDevice';
import { checkSecretStorageKey, decryptSecret, type EncryptedSecret } from './secretStorage';
import { markSetupStarted, readInterruptedSetup } from './interruptedSetup';
import {
  DEFAULT_KEY_TYPE, isSetupRunning, protectHistory, ReauthAfterRecovery, readProtection, SECRET_NAMES, StrongFactorTooNew, type SetupStep,
} from './setup';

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

  it('re-authenticates when a weak grant cannot replace the keys, and finishes with the strong grant (L136)', async () => {
    const server = new FakeKeyServer();
    const first = await device(server, otherSession);
    await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => undefined }, createRecoveryKey());
    const second = await device(server);
    server.reauth(sessionId, false);
    const reauth = vi.fn(async () => { server.reauth(sessionId); return { expires_in: 300, strong: true }; });

    await protectHistory({ runtime: second.runtime, api: second.api, reauth }, createRecoveryKey());

    expect(reauth).toHaveBeenCalledTimes(1);
    expect(server.backups.get(userId)!.version).toBe('2');
    await expect(readProtection(second)).resolves.toBe('on');
  });

  it('stops with an explanation when no factor is old enough, and leaves the old protection in place (L136)', async () => {
    const server = new FakeKeyServer();
    const first = await device(server, otherSession);
    await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => undefined }, createRecoveryKey());
    const keyId = server.getAccountData(userId, DEFAULT_KEY_TYPE);
    const second = await device(server);
    const weak = vi.fn(async () => { server.reauth(sessionId, false); return { expires_in: 300, strong: false }; });
    const withoutStrongField = vi.fn(async () => { server.reauth(sessionId, false); });

    await expect(protectHistory({ runtime: second.runtime, api: second.api, reauth: weak }, createRecoveryKey())).rejects.toBeInstanceOf(StrongFactorTooNew);
    await expect(protectHistory({ runtime: second.runtime, api: second.api, reauth: withoutStrongField }, createRecoveryKey()))
      .rejects.toBeInstanceOf(StrongFactorTooNew);

    expect(weak).toHaveBeenCalledTimes(1);
    expect(withoutStrongField).toHaveBeenCalledTimes(1);
    expect(server.getAccountData(userId, DEFAULT_KEY_TYPE)).toEqual(keyId);
    expect(server.backups.get(userId)!.version).toBe('1');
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
});
