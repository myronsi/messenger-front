import { deriveSecretStorageKey } from '@/shared/auth/deviceRecoveryKey';
import { sendKeyRequests, type CryptoRuntime } from './cryptoRuntime';
import { isReauthRequired, type E2eeObject, type KeyApi } from './keyApi';
import { createKeyDescription, encryptSecret, randomKeyId } from './secretStorage';

export const SECRET_NAMES = {
  master: 'm.cross_signing.master',
  selfSigning: 'm.cross_signing.self_signing',
  userSigning: 'm.cross_signing.user_signing',
  backup: 'm.megolm_backup.v1',
} as const;

export const DEFAULT_KEY_TYPE = 'm.secret_storage.default_key';

export type SetupStep = 'cross-signing' | 'backup' | 'secret-storage' | 'done';
export type ProtectionStatus = 'off' | 'on' | 'other-device';

export interface SetupDeps {
  runtime: Pick<CryptoRuntime, 'use'>;
  api: Pick<KeyApi, 'send' | 'putAccountData' | 'createBackup'>;
  reauth: () => Promise<void>;
}

const withGrant = (reauth: () => Promise<void>) => async <T,>(write: () => Promise<T>): Promise<T> => {
  try {
    return await write();
  } catch (error) {
    if (!isReauthRequired(error)) throw error;
    await reauth();
    return write();
  }
};

export const protectHistory = async (deps: SetupDeps, recoveryKey: Uint8Array<ArrayBuffer>, onStep: (step: SetupStep) => void = () => undefined) => {
  const storageKey = await deriveSecretStorageKey(recoveryKey);
  const granted = withGrant(deps.reauth);
  try {
    await deps.runtime.use(async (engine) => {
      onStep('cross-signing');
      for (const request of await engine.bootstrapCrossSigning()) {
        await granted(() => sendKeyRequests(engine, deps.api.send, [request]));
      }
      const seeds = await engine.exportCrossSigning();
      if (!seeds) throw new Error('the cross-signing keys were not created');

      onStep('backup');
      const backup = await engine.prepareBackup();
      const version = await granted(() => deps.api.createBackup(backup.algorithm, backup.authData));
      await engine.activateBackup(version);

      onStep('secret-storage');
      const keyId = randomKeyId();
      const description = await createKeyDescription(storageKey);
      await granted(() => deps.api.putAccountData(`m.secret_storage.key.${keyId}`, { ...description }));
      const secrets: [string, string][] = [
        [SECRET_NAMES.master, seeds.master],
        [SECRET_NAMES.selfSigning, seeds.selfSigning],
        [SECRET_NAMES.userSigning, seeds.userSigning],
        [SECRET_NAMES.backup, backup.privateKey],
      ];
      for (const [name, secret] of secrets) {
        const content: E2eeObject = { encrypted: { [keyId]: await encryptSecret(secret, storageKey, name) } };
        await granted(() => deps.api.putAccountData(name, content));
      }
      await granted(() => deps.api.putAccountData(DEFAULT_KEY_TYPE, { key: keyId }));
    });
    onStep('done');
  } finally {
    storageKey.fill(0);
  }
};

export interface StatusDeps {
  runtime: Pick<CryptoRuntime, 'use'>;
  api: Pick<KeyApi, 'getAccountData' | 'getBackup'>;
}

export const readProtection = async ({ runtime, api }: StatusDeps): Promise<ProtectionStatus> => {
  const [local, defaultKey, backup] = await Promise.all([
    runtime.use((engine) => engine.status()),
    api.getAccountData(DEFAULT_KEY_TYPE),
    api.getBackup(),
  ]);
  if (local.crossSigning && defaultKey && backup && local.backupVersion === backup.version) return 'on';
  return defaultKey || backup ? 'other-device' : 'off';
};
