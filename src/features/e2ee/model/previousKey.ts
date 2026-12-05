import { deriveSecretStorageKey } from '@/shared/auth/deviceRecoveryKey';
import type { CryptoRuntime } from './cryptoRuntime';
import type { KeptSecrets } from './engine';
import type { KeyApi } from './keyApi';
import { checkSecretStorageKey, decryptSecret, type EncryptedSecret } from './secretStorage';
import { DEFAULT_KEY_TYPE, readServerBackup, SECRET_NAMES } from './setup';

export class PreviousKeyMismatch extends Error {
  constructor() { super('This key does not unlock the previous history protection.'); }
}

export interface PreviousKeyDeps {
  runtime: Pick<CryptoRuntime, 'use'>;
  api: Pick<KeyApi, 'getAccountData' | 'getBackup'>;
}

const readSecret = async (api: PreviousKeyDeps['api'], name: string, keyId: string, storageKey: Uint8Array<ArrayBuffer>) => {
  const encrypted = (await api.getAccountData(name))?.encrypted as Record<string, EncryptedSecret> | undefined;
  const secret = encrypted?.[keyId];
  return secret ? decryptSecret(secret, storageKey, name).catch(() => null) : null;
};

export const restoreFromPreviousKey = async ({ runtime, api }: PreviousKeyDeps, previousKey: Uint8Array<ArrayBuffer>): Promise<KeptSecrets> => {
  const keyId = (await api.getAccountData(DEFAULT_KEY_TYPE))?.key;
  if (typeof keyId !== 'string' || !keyId) throw new PreviousKeyMismatch();
  const description = await api.getAccountData(`m.secret_storage.key.${keyId}`);
  const storageKey = await deriveSecretStorageKey(previousKey);
  try {
    if (!description || !await checkSecretStorageKey(storageKey, description)) throw new PreviousKeyMismatch();
    const [master, selfSigning, userSigning, backup] = await Promise.all(
      [SECRET_NAMES.master, SECRET_NAMES.selfSigning, SECRET_NAMES.userSigning, SECRET_NAMES.backup]
        .map((name) => readSecret(api, name, keyId, storageKey)),
    );
    const server = await readServerBackup(api);
    const secrets: KeptSecrets = {
      ...(master && selfSigning && userSigning ? { crossSigning: { master, selfSigning, userSigning } } : {}),
      ...(backup && server ? { backup: { privateKey: backup, version: server.version } } : {}),
    };
    return await runtime.use((engine, userId) => engine.importSecrets(userId, secrets, server));
  } finally {
    storageKey.fill(0);
  }
};
