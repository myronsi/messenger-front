import { deriveSecretStorageKey } from '@/shared/auth/deviceRecoveryKey';
import type { CryptoRuntime } from './cryptoRuntime';
import type { KeptSecrets } from './engine';
import type { KeyApi } from './keyApi';
import { checkSecretStorageKey, randomKeyId } from './secretStorage';
import { sendKeyRequests } from './sendKeyRequests';
import { storageKeyId } from './setup';
import { restoreStoredSecrets } from './storedSecrets';

export class RecoveryKeyOpensNothing extends Error {
  constructor() { super('This recovery key does not open the history protection of this account.'); }
}

export interface UnlockDeps {
  runtime: Pick<CryptoRuntime, 'use' | 'keysChanged' | 'flushSoon'>;
  api: Pick<KeyApi, 'getAccountData' | 'getBackup' | 'send'>;
}

export const completeUnlock = async ({ runtime, api }: UnlockDeps, imported: KeptSecrets, opensNothing: () => Error) => {
  if (!imported.crossSigning && !imported.backup) throw opensNothing();
  if (imported.crossSigning) await runtime.use(async (engine) => sendKeyRequests(engine, api.send, await engine.crossSignThisDevice()));
  runtime.flushSoon();
  runtime.keysChanged();
  return imported;
};

const recoveryKeyFits = async (api: UnlockDeps['api'], recoveryKey: Uint8Array<ArrayBuffer>) => {
  const keyId = await storageKeyId(api, '');
  const description = keyId ? await api.getAccountData(`m.secret_storage.key.${keyId}`) : null;
  if (!description) return true;
  const storageKey = await deriveSecretStorageKey(recoveryKey);
  try {
    return await checkSecretStorageKey(storageKey, description);
  } finally {
    storageKey.fill(0);
  }
};

export const unlockWithRecoveryKey = async (deps: UnlockDeps, recoveryKey: Uint8Array<ArrayBuffer>) => {
  if (!await recoveryKeyFits(deps.api, recoveryKey)) throw new RecoveryKeyOpensNothing();
  return completeUnlock(deps, await restoreStoredSecrets(deps, recoveryKey, null, randomKeyId()), () => new RecoveryKeyOpensNothing());
};
