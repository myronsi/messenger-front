import type { CryptoRuntime } from './cryptoRuntime';
import type { KeptSecrets } from './engine';
import type { KeyApi } from './keyApi';
import { randomKeyId } from './secretStorage';
import { sendKeyRequests } from './sendKeyRequests';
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

export const unlockWithRecoveryKey = async (deps: UnlockDeps, recoveryKey: Uint8Array<ArrayBuffer>) =>
  completeUnlock(deps, await restoreStoredSecrets(deps, recoveryKey, null, randomKeyId()), () => new RecoveryKeyOpensNothing());
