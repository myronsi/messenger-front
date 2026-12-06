import { deriveSecretStorageKey } from '@/shared/auth/deviceRecoveryKey';
import type { CryptoRuntime } from './cryptoRuntime';
import type { KeptSecrets } from './engine';
import type { KeyApi } from './keyApi';
import { checkSecretStorageKey, decryptSecret, type EncryptedSecret } from './secretStorage';
import { readServerBackup, refreshOwnIdentity, SECRET_NAMES, storageKeyId } from './setup';

export class PreviousKeyMismatch extends Error {
  constructor() { super('This key does not unlock the previous history protection.'); }
}

export interface StoredSecretsDeps {
  runtime: Pick<CryptoRuntime, 'use'>;
  api: Pick<KeyApi, 'getAccountData' | 'getBackup' | 'send'>;
}

const readSecret = async (api: StoredSecretsDeps['api'], name: string, keyId: string, storageKeys: Uint8Array<ArrayBuffer>[]) => {
  const secret = ((await api.getAccountData(name))?.encrypted as Record<string, EncryptedSecret> | undefined)?.[keyId];
  if (!secret) return null;
  for (const storageKey of storageKeys) {
    const plain = await decryptSecret(secret, storageKey, name).catch(() => null);
    if (plain !== null) return plain;
  }
  return null;
};

const previousStorageKey = async (api: StoredSecretsDeps['api'], keyId: string, previousKey: Uint8Array<ArrayBuffer>) => {
  const description = await api.getAccountData(`m.secret_storage.key.${keyId}`);
  const storageKey = await deriveSecretStorageKey(previousKey);
  if (description && await checkSecretStorageKey(storageKey, description)) return storageKey;
  storageKey.fill(0);
  throw new PreviousKeyMismatch();
};

const importWithKeys = async (deps: StoredSecretsDeps, keyId: string, storageKeys: Uint8Array<ArrayBuffer>[]): Promise<KeptSecrets> => {
  const { runtime, api } = deps;
  const [master, selfSigning, userSigning, backup] = await Promise.all(
    [SECRET_NAMES.master, SECRET_NAMES.selfSigning, SECRET_NAMES.userSigning, SECRET_NAMES.backup]
      .map((name) => readSecret(api, name, keyId, storageKeys)),
  );
  await refreshOwnIdentity(deps);
  const server = await readServerBackup(api);
  const secrets: KeptSecrets = {
    ...(master && selfSigning && userSigning ? { crossSigning: { master, selfSigning, userSigning } } : {}),
    ...(backup && server ? { backup: { privateKey: backup, version: server.version } } : {}),
  };
  return runtime.use((engine, userId) => engine.importSecrets(userId, secrets, server));
};

export const restoreWithStorageKey = (deps: StoredSecretsDeps, keyId: string, storageKey: Uint8Array<ArrayBuffer>) =>
  importWithKeys(deps, keyId, [storageKey]);

export const restoreStoredSecrets = async (
  deps: StoredSecretsDeps, recoveryKey: Uint8Array<ArrayBuffer>, previousKey: Uint8Array<ArrayBuffer> | null, pendingKeyId: string,
): Promise<KeptSecrets> => {
  const keyId = await storageKeyId(deps.api, pendingKeyId);
  const storageKeys = [await deriveSecretStorageKey(recoveryKey)];
  try {
    if (previousKey) storageKeys.push(await previousStorageKey(deps.api, keyId, previousKey));
    return await importWithKeys(deps, keyId, storageKeys);
  } finally {
    storageKeys.forEach((storageKey) => storageKey.fill(0));
  }
};
