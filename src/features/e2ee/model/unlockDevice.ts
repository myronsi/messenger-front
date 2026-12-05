import type { CryptoRuntime } from './cryptoRuntime';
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

export const unlockWithRecoveryKey = async (deps: UnlockDeps, recoveryKey: Uint8Array<ArrayBuffer>) => {
  const { runtime, api } = deps;
  const imported = await restoreStoredSecrets(deps, recoveryKey, null, randomKeyId());
  if (!imported.crossSigning && !imported.backup) throw new RecoveryKeyOpensNothing();
  if (imported.crossSigning) await runtime.use(async (engine) => sendKeyRequests(engine, api.send, await engine.crossSignThisDevice()));
  runtime.flushSoon();
  runtime.keysChanged();
  return imported;
};
