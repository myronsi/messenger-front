import { problemCode, problemStatus } from '@/shared/api/problem';
import { deriveSecretStorageKey } from '@/shared/auth/deviceRecoveryKey';
import { wipeDecryptedTexts } from '@/shared/lib/encryptedText';
import { RuntimeNotReady, type CryptoRuntime } from './cryptoRuntime';
import { sendKeyRequests } from './sendKeyRequests';
import type { ServerBackup } from './engine';
import { isReauthRequired, type E2eeObject, type KeyApi, type ReauthGrant } from './keyApi';
import { createKeyDescription, encryptSecret, randomKeyId } from './secretStorage';

export const SECRET_NAMES = {
  master: 'm.cross_signing.master',
  selfSigning: 'm.cross_signing.self_signing',
  userSigning: 'm.cross_signing.user_signing',
  backup: 'm.megolm_backup.v1',
} as const;

export const DEFAULT_KEY_TYPE = 'm.secret_storage.default_key';

export type SetupStep = 'cross-signing' | 'backup' | 'secret-storage' | 'done';
export type ProtectionStatus = 'off' | 'on' | 'finishing' | 'other-device';

export interface SetupDeps {
  runtime: Pick<CryptoRuntime, 'use' | 'sessionKey'>;
  api: Pick<KeyApi, 'send' | 'putAccountData' | 'createBackup' | 'getAccountData' | 'getBackup'>;
  reauth: () => Promise<ReauthGrant | void>;
}

export class ReauthAfterRecovery extends Error {
  constructor() { super('History protection can only be set up 24 hours after an account recovery.'); }
}

export class StrongFactorTooNew extends Error {
  constructor() { super('Resetting history protection needs a two-factor code or a recovery key that is at least 24 hours old.'); }
}

const isStrongReauthRequired = (error: unknown) => problemStatus(error) === 403 && problemCode(error) === 'strong_reauth_required';

export const isStrongFactorTooNew = (error: unknown) => error instanceof StrongFactorTooNew || isStrongReauthRequired(error);

const withGrant = (reauth: SetupDeps['reauth']) => async <T,>(write: () => Promise<T>): Promise<T> => {
  try {
    return await write();
  } catch (error) {
    const strongNeeded = isStrongReauthRequired(error);
    if (!strongNeeded && !isReauthRequired(error)) throw error;
    const grant = await reauth().catch((failure: unknown) => {
      throw problemStatus(failure) === 409 && problemCode(failure) === 'conflict' ? new ReauthAfterRecovery() : failure;
    });
    if (strongNeeded && grant?.strong === false) throw new StrongFactorTooNew();
    return write().catch((failure: unknown) => {
      throw isStrongReauthRequired(failure) ? new StrongFactorTooNew() : failure;
    });
  }
};

export const readServerBackup = async (api: Pick<KeyApi, 'getBackup'>): Promise<ServerBackup | null> => {
  const backup = await api.getBackup();
  const publicKey = backup?.auth_data.public_key;
  return backup && typeof publicKey === 'string' ? { version: backup.version, publicKey } : null;
};

export const wouldReplaceBackup = async ({ runtime, api }: { runtime: Pick<CryptoRuntime, 'use'>; api: Pick<KeyApi, 'getBackup'> }) => {
  const current = await readServerBackup(api);
  return !!current && !await runtime.use((engine) => engine.keptBackupKey(current));
};

export const readStorageCheck = async (api: Pick<KeyApi, 'getAccountData'>) => {
  const keyId = (await api.getAccountData(DEFAULT_KEY_TYPE))?.key;
  if (typeof keyId !== 'string' || !keyId) return null;
  const iv = (await api.getAccountData(`m.secret_storage.key.${keyId}`))?.iv;
  return typeof iv === 'string' ? iv : null;
};

export const refreshOwnIdentity = async ({ runtime, api }: { runtime: Pick<CryptoRuntime, 'use'>; api: Pick<KeyApi, 'send'> }) => {
  await runtime.use(async (engine, userId) => {
    const query = await engine.ownKeysQuery(userId);
    if (query) await sendKeyRequests(engine, api.send, [query]);
  });
};

export const storageKeyId = async (api: Pick<KeyApi, 'getAccountData'>, pendingKeyId: string) => {
  const current = (await api.getAccountData(DEFAULT_KEY_TYPE))?.key;
  return typeof current === 'string' && current ? current : pendingKeyId;
};

const running = new WeakMap<object, Promise<void>>();

export const isSetupRunning = (runtime: Pick<CryptoRuntime, 'sessionKey'>) => {
  const key = runtime.sessionKey();
  return key !== null && running.has(key);
};

export const protectHistory = (
  deps: SetupDeps, recoveryKey: Uint8Array<ArrayBuffer>, onStep: (step: SetupStep) => void = () => undefined, pendingKeyId = randomKeyId(),
) => {
  const key = deps.runtime.sessionKey();
  if (!key) return Promise.reject(new RuntimeNotReady());
  const active = running.get(key);
  if (active) return active;
  void wipeDecryptedTexts();
  const run = runSetup(deps, recoveryKey, onStep, pendingKeyId).finally(() => {
    if (running.get(key) === run) running.delete(key);
  });
  running.set(key, run);
  return run;
};

type Granted = ReturnType<typeof withGrant>;

const newCrossSigning = async ({ runtime, api }: SetupDeps, granted: Granted) => {
  const requests = await runtime.use((engine) => engine.bootstrapCrossSigning());
  for (const request of requests) {
    await granted(() => runtime.use((engine) => sendKeyRequests(engine, api.send, [request])));
  }
  const seeds = await runtime.use((engine) => engine.exportCrossSigning());
  if (!seeds) throw new Error('the cross-signing keys were not created');
  return seeds;
};

const newBackup = async ({ runtime, api }: SetupDeps, granted: Granted) => {
  const backup = await runtime.use((engine) => engine.prepareBackup());
  const version = await granted(() => api.createBackup(backup.algorithm, backup.authData));
  await runtime.use((engine) => engine.activateBackup(version));
  return backup.privateKey;
};

const encryptedMap = (content: E2eeObject | null) => {
  const encrypted = content?.encrypted;
  return encrypted && typeof encrypted === 'object' ? { ...encrypted as Record<string, unknown> } : {};
};

const runSetup = async (deps: SetupDeps, recoveryKey: Uint8Array<ArrayBuffer>, onStep: (step: SetupStep) => void, pendingKeyId: string) => {
  const storageKey = await deriveSecretStorageKey(recoveryKey);
  const granted = withGrant(deps.reauth);
  const { runtime, api } = deps;
  try {
    onStep('cross-signing');
    await refreshOwnIdentity(deps);
    const keptSeeds = await runtime.use((engine, userId) => engine.keptCrossSigning(userId));
    const seeds = keptSeeds ?? await newCrossSigning(deps, granted);

    onStep('backup');
    const current = await readServerBackup(api);
    const kept = current ? await runtime.use((engine) => engine.keptBackupKey(current)) : null;
    const backupKey = kept ?? await newBackup(deps, granted);

    onStep('secret-storage');
    const keyId = await storageKeyId(api, pendingKeyId);
    const sameSecrets = !!keptSeeds && !!kept;
    const otherKeys = Object.keys(encryptedMap(await api.getAccountData(SECRET_NAMES.master))).filter((id) => id !== keyId);
    const secrets: [string, string][] = [
      [SECRET_NAMES.master, seeds.master],
      [SECRET_NAMES.selfSigning, seeds.selfSigning],
      [SECRET_NAMES.userSigning, seeds.userSigning],
      [SECRET_NAMES.backup, backupKey],
    ];
    for (const [name, secret] of secrets) {
      const others = sameSecrets ? encryptedMap(await api.getAccountData(name)) : {};
      const content: E2eeObject = { encrypted: { ...others, [keyId]: await encryptSecret(secret, storageKey, name) } };
      await granted(() => api.putAccountData(name, content));
    }
    if (!sameSecrets) for (const id of otherKeys) await granted(() => api.putAccountData(`m.secret_storage.key.${id}`, {}));
    const description = await createKeyDescription(storageKey);
    await granted(() => api.putAccountData(`m.secret_storage.key.${keyId}`, { ...description }));
    await granted(() => api.putAccountData(DEFAULT_KEY_TYPE, { key: keyId }));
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
  if (!defaultKey && !backup) return 'off';
  return local.deviceVerified && (!local.crossSigning || local.backupVersion === null) ? 'finishing' : 'other-device';
};
