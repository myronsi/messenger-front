import { vi, expect } from 'vitest';
import { deriveSecretStorageKey } from '@/shared/auth/deviceRecoveryKey';
import { createCryptoRuntime, type CryptoRuntime } from '../model/cryptoRuntime';
import type { KeyApi } from '../model/keyApi';
import { decryptSecret, type EncryptedSecret } from '../model/secretStorage';
import { DEFAULT_KEY_TYPE, SECRET_NAMES } from '../model/setup';
import type { FakeKeyServer } from './fakeKeyServer';
import { fakeLocks, memoryEngines, memoryStoreKeys, serverApi, timers } from './fakeRuntime';

export const userId = '@0b6a2a9e-3f7e-4c41-9d0b-5d7f3f1e2a10:messenger';
export const sessionId = 'a1f4c2d6-0e7b-4b8a-9c3d-6e5f4a3b2c10';
export const otherSession = 'c3a6e4d8-2a9d-4dac-9e5f-8a7b6c5d4e32';
export const runtimes: CryptoRuntime[] = [];

export const device = async (server: FakeKeyServer, deviceId = sessionId, owner = userId) => {
  const engines = memoryEngines();
  const runtime = createCryptoRuntime({
    api: serverApi(server, owner, deviceId), storeKeys: memoryStoreKeys(), lock: fakeLocks().lock, openEngine: engines.open, ...timers(),
  });
  runtimes.push(runtime);
  runtime.start(deviceId);
  await vi.waitFor(() => expect(runtime.getState().status).toBe('ready'));
  const api: Pick<KeyApi, 'send' | 'putAccountData' | 'createBackup' | 'getAccountData' | 'getBackup' | 'getBackupKeys'> = {
    send: server.senderFor(owner, deviceId),
    putAccountData: async (type, content) => server.putAccountData(owner, deviceId, type, content),
    createBackup: async (algorithm, authData) => server.createBackup(owner, deviceId, algorithm, authData),
    getAccountData: async (type) => server.getAccountData(owner, type),
    getBackup: async () => {
      const backup = server.backups.get(owner);
      return backup ? { ...backup, count: 0, etag: '0' } : null;
    },
    getBackupKeys: async (version) => server.backupKeys(owner, version) as Awaited<ReturnType<KeyApi['getBackupKeys']>>,
  };
  return { runtime, api, engines };
};

export const readSeeds = async (server: FakeKeyServer, recoveryKey: Uint8Array<ArrayBuffer>) => {
  const storageKey = await deriveSecretStorageKey(recoveryKey);
  const keyId = (server.getAccountData(userId, DEFAULT_KEY_TYPE) as { key: string }).key;
  const read = (name: string) => {
    const stored = server.getAccountData(userId, name) as { encrypted: Record<string, EncryptedSecret> };
    return decryptSecret(stored.encrypted[keyId], storageKey, name);
  };
  return { master: await read(SECRET_NAMES.master), backup: await read(SECRET_NAMES.backup) };
};
