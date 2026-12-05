import { initAsync, type OlmMachine } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, otherSession, readSeeds, runtimes, sessionId, userId } from '../test/setupDevice';
import { createCryptoEngine } from './engine';
import { protectHistory, readProtection, refreshOwnIdentity } from './setup';
import { PreviousKeyMismatch, restoreStoredSecrets } from './storedSecrets';

describe('stored secrets', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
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

    const newKey = createRecoveryKey();
    await expect(restoreStoredSecrets(second, newKey, createRecoveryKey(), 'pending-key-id')).rejects.toBeInstanceOf(PreviousKeyMismatch);
    const restored = await restoreStoredSecrets(second, newKey, previousKey, 'pending-key-id');
    expect(Object.keys(restored).sort()).toEqual(['backup', 'crossSigning']);
    const createBackup = vi.spyOn(second.api, 'createBackup');
    await protectHistory({ runtime: second.runtime, api: second.api, reauth: async () => { server.reauth(sessionId); } }, newKey);

    expect(server.signingKeys(userId).master).toEqual(master);
    expect(createBackup).not.toHaveBeenCalled();
    expect(await readSeeds(server, newKey)).toEqual(before);
    await expect(readProtection(second)).resolves.toBe('on');
  });

  const cutAfter = (api: Awaited<ReturnType<typeof device>>['api'], writes: number) => {
    let left = writes;
    return {
      ...api,
      putAccountData: vi.fn(async (type: string, content: Parameters<typeof api.putAccountData>[1]) => {
        if (left <= 0) throw new TypeError('Failed to fetch');
        await api.putAccountData(type, content);
        left -= 1;
      }),
    };
  };

  const interruptedRun = async (writes: number) => {
    const server = new FakeKeyServer();
    const first = await device(server, otherSession);
    const reauthFirst = async () => { server.reauth(otherSession); };
    const previousKey = createRecoveryKey();
    await protectHistory({ runtime: first.runtime, api: first.api, reauth: reauthFirst }, previousKey);
    const before = { master: server.signingKeys(userId).master, seeds: await readSeeds(server, previousKey) };
    const newKey = createRecoveryKey();
    await expect(protectHistory({ runtime: first.runtime, api: cutAfter(first.api, writes), reauth: reauthFirst }, newKey, undefined, 'pending-key-id'))
      .rejects.toThrow('Failed to fetch');
    const second = await device(server);
    await expect(second.runtime.use((engine, id) => engine.keptCrossSigning(id))).resolves.toBeNull();
    return { server, second, previousKey, newKey, before };
  };

  describe.each([1, 2, 3, 4])('a setup cut after %i of the 4 secrets, finished on a device without its own keys', (writes) => {
    it('keeps the master key and the backup with the previous key', async () => {
      const { server, second, previousKey, newKey, before } = await interruptedRun(writes);
      const createBackup = vi.spyOn(second.api, 'createBackup');

      const restored = await restoreStoredSecrets(second, newKey, previousKey, 'pending-key-id');
      await protectHistory({ runtime: second.runtime, api: second.api, reauth: async () => { server.reauth(sessionId); } }, newKey);

      expect(Object.keys(restored).sort()).toEqual(['backup', 'crossSigning']);
      expect(server.signingKeys(userId).master).toEqual(before.master);
      expect(createBackup).not.toHaveBeenCalled();
      expect(server.backups.get(userId)!.version).toBe('1');
      expect(await readSeeds(server, newKey)).toEqual(before.seeds);
      await expect(readProtection(second)).resolves.toBe('on');
    });

    it('keeps what the new key already reads without the previous key', async () => {
      const { server, second, newKey, before } = await interruptedRun(writes);

      const restored = await restoreStoredSecrets(second, newKey, null, 'pending-key-id');
      await protectHistory({ runtime: second.runtime, api: second.api, reauth: async () => { server.reauth(sessionId); } }, newKey);

      const crossSigningKept = writes >= 3;
      const backupKept = writes === 4;
      expect(Object.keys(restored).sort()).toEqual([...(backupKept ? ['backup'] : []), ...(crossSigningKept ? ['crossSigning'] : [])]);
      expect(server.signingKeys(userId).master).toEqual(crossSigningKept ? before.master : expect.not.objectContaining(before.master));
      expect(server.backups.get(userId)!.version).toBe(backupKept ? '1' : '2');
      const after = await readSeeds(server, newKey);
      expect(after.master === before.seeds.master).toBe(crossSigningKept);
      expect(after.backup === before.seeds.backup).toBe(backupKept);
      await expect(readProtection(second)).resolves.toBe('on');
    });
  });

  it('asks the server for its own identity before it keeps local cross-signing keys', async () => {
    const server = new FakeKeyServer();
    const first = await device(server, otherSession);
    await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => { server.reauth(otherSession); } }, createRecoveryKey());
    const second = await device(server);
    await protectHistory({ runtime: second.runtime, api: second.api, reauth: async () => { server.reauth(sessionId); } }, createRecoveryKey());
    const resetMaster = server.signingKeys(userId).master;

    const firstKey = createRecoveryKey();
    await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => { server.reauth(otherSession); } }, firstKey);

    expect(server.signingKeys(userId).master).not.toEqual(resetMaster);
    const third = await device(server, 'e5c8a6f0-4cbf-4fce-8a71-0c9d8e7f6a54');
    const restored = await restoreStoredSecrets(third, firstKey, null, 'pending-key-id');
    expect(Object.keys(restored).sort()).toEqual(['backup', 'crossSigning']);
  });

  it('keeps no cross-signing keys that belong to another identity, without an error', async () => {
    const elsewhere = new FakeKeyServer();
    const stranger = await device(elsewhere, otherSession);
    await protectHistory({ runtime: stranger.runtime, api: stranger.api, reauth: async () => undefined }, createRecoveryKey());
    const foreign = (await stranger.runtime.use((engine) => engine.exportCrossSigning()))!;
    const server = new FakeKeyServer();
    const first = await device(server, otherSession);
    await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => undefined }, createRecoveryKey());
    const second = await device(server);
    await refreshOwnIdentity(second);

    await expect(second.runtime.use((engine, id) => engine.importSecrets(id, { crossSigning: foreign }, null))).resolves.toEqual({});
  });

  it('stops on an import error that is not a key mismatch, so valid keys are not replaced', async () => {
    const machine = {
      getIdentity: async () => undefined,
      importCrossSigningKeys: async () => { throw new Error('the crypto store could not be written'); },
    } as unknown as OlmMachine;
    const seeds = { master: 'master', selfSigning: 'self', userSigning: 'user' };

    await expect(createCryptoEngine(machine).importSecrets(userId, { crossSigning: seeds }, null)).rejects.toThrow('the crypto store could not be written');
  });
});
