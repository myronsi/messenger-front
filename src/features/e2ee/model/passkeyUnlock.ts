import { base64Url, hkdf } from '@/shared/auth/deviceRecoveryKey';
import { copyAndWipe, HISTORY_UNLOCK_PRF_SALT, type SignInPrf } from '@/shared/auth/historyUnlockPrf';
import type { CryptoRuntime } from './cryptoRuntime';
import type { KeyApi } from './keyApi';
import {
  checkSecretStorageKey, createKeyDescription, decodeBase64, encodeBase64, encryptSecret, SECRET_STORAGE_ALGORITHM,
  type SecretStorageKeyDescription,
} from './secretStorage';
import { DEFAULT_KEY_TYPE, readServerBackup, SECRET_NAMES } from './setup';
import { restoreWithStorageKey } from './storedSecrets';
import { completeUnlock, type UnlockDeps } from './unlockDevice';

export const PASSKEY_STORAGE_INFO = 'messenger/passkey/secret-storage/v1';

const KEY_TYPE_PREFIX = 'm.secret_storage.key.';
const PROTECTED_SECRETS = [SECRET_NAMES.master, SECRET_NAMES.selfSigning, SECRET_NAMES.userSigning, SECRET_NAMES.backup];
const SIGN_IN_SALT = encodeBase64(HISTORY_UNLOCK_PRF_SALT);
const ASSERTION_TIMEOUT_MS = 60_000;

type Bytes = Uint8Array<ArrayBuffer>;
type Encrypted = Record<string, unknown>;

export interface PasskeyKeyDescription extends SecretStorageKeyDescription {
  passkey: { credential_id: string; prf_salt: string };
}

export interface PasskeyUnlock {
  keyId: string;
  credentialId: string;
  description: PasskeyKeyDescription;
}

export type PasskeyCredentials = Pick<CredentialsContainer, 'get'>;

export class PasskeyWithoutPrf extends Error {
  constructor() { super('This passkey cannot unlock the history.'); }
}

export class PasskeyOpensNothing extends Error {
  constructor() { super('This passkey does not open the history protection of this account.'); }
}

export class HistoryNotProtectedHere extends Error {
  constructor() { super('This device does not hold the history protection keys.'); }
}

export class DefaultKeyKept extends Error {
  constructor() { super('The recovery key cannot be removed.'); }
}

export interface PasskeyDeps {
  runtime: Pick<CryptoRuntime, 'use'>;
  api: Pick<KeyApi, 'getAccountData' | 'putAccountData' | 'getBackup'>;
  credentials?: PasskeyCredentials;
}

export type PasskeyUnlockDeps = UnlockDeps & { credentials?: PasskeyCredentials };

const browserCredentials = (): PasskeyCredentials => navigator.credentials;

export const derivePasskeyStorageKey = (prfOutput: Bytes) => hkdf(prfOutput, PASSKEY_STORAGE_INFO);

export const passkeyKeyId = async (credentialId: string, signInSalt = true) => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', decodeBase64(credentialId)));
  return `${signInSalt ? 'passkey_signin_' : 'passkey_'}${[...digest.slice(0, 12)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
};

export const opensAtSignIn = (unlock: PasskeyUnlock) => unlock.description.passkey.prf_salt === SIGN_IN_SALT;

const isPasskeyDescription = (value: unknown): value is PasskeyKeyDescription => {
  if (!value || typeof value !== 'object') return false;
  const { algorithm, iv, mac, passkey } = value as Record<string, unknown>;
  if (algorithm !== SECRET_STORAGE_ALGORITHM || typeof iv !== 'string' || typeof mac !== 'string') return false;
  if (!passkey || typeof passkey !== 'object') return false;
  const { credential_id: credentialId, prf_salt: salt } = passkey as Record<string, unknown>;
  return typeof credentialId === 'string' && credentialId.length > 0 && typeof salt === 'string' && salt.length > 0;
};

const defaultKeyId = async (api: Pick<KeyApi, 'getAccountData'>) => {
  const key = (await api.getAccountData(DEFAULT_KEY_TYPE))?.key;
  return typeof key === 'string' && key ? key : null;
};

const encryptedOf = (content: Record<string, unknown> | null): Encrypted => {
  const encrypted = content?.encrypted;
  return encrypted && typeof encrypted === 'object' ? { ...encrypted as Encrypted } : {};
};

export const listPasskeyUnlocks = async (api: Pick<KeyApi, 'getAccountData'>): Promise<PasskeyUnlock[]> => {
  const [defaultId, master] = await Promise.all([defaultKeyId(api), api.getAccountData(SECRET_NAMES.master)]);
  const keyIds = Object.keys(encryptedOf(master)).filter((keyId) => keyId !== defaultId);
  const found = await Promise.all(keyIds.map(async (keyId): Promise<PasskeyUnlock | null> => {
    const description = await api.getAccountData(`${KEY_TYPE_PREFIX}${keyId}`);
    return isPasskeyDescription(description) ? { keyId, credentialId: description.passkey.credential_id, description } : null;
  }));
  return found.filter((unlock): unlock is PasskeyUnlock => unlock !== null);
};

const assertWithPrf = async (credentials: PasskeyCredentials, credentialIds: string[], prf: AuthenticationExtensionsPRFInputs) => {
  const credential = await credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: credentialIds.map((id) => ({ type: 'public-key', id: decodeBase64(id) })),
      userVerification: 'required',
      timeout: ASSERTION_TIMEOUT_MS,
      extensions: { prf },
    },
  }) as PublicKeyCredential | null;
  if (!credential) throw new PasskeyWithoutPrf();
  const first = credential.getClientExtensionResults().prf?.results?.first;
  return { credentialId: base64Url(new Uint8Array(credential.rawId)), output: first ? copyAndWipe(first) : null };
};

const storageKeyFrom = async (output: Bytes) => {
  try {
    return await derivePasskeyStorageKey(output);
  } finally {
    output.fill(0);
  }
};

const localSecrets = async ({ runtime, api }: Pick<PasskeyDeps, 'runtime' | 'api'>): Promise<[string, string][]> => {
  const server = await readServerBackup(api);
  const [seeds, backup] = await runtime.use(async (engine, userId) => [
    await engine.keptCrossSigning(userId),
    server ? await engine.keptBackupKey(server) : null,
  ] as const);
  if (!seeds || !backup) throw new HistoryNotProtectedHere();
  return [
    [SECRET_NAMES.master, seeds.master],
    [SECRET_NAMES.selfSigning, seeds.selfSigning],
    [SECRET_NAMES.userSigning, seeds.userSigning],
    [SECRET_NAMES.backup, backup],
  ];
};

export const createPrfSalt = (): Bytes => new Uint8Array(HISTORY_UNLOCK_PRF_SALT);

const writePasskeyKey = async (api: PasskeyDeps['api'], secrets: [string, string][], credentialId: string, storageKey: Bytes) => {
  const keyId = await passkeyKeyId(credentialId);
  for (const [name, secret] of secrets) {
    const current = await api.getAccountData(name);
    const encrypted = { ...encryptedOf(current), [keyId]: await encryptSecret(secret, storageKey, name) };
    await api.putAccountData(name, { ...current, encrypted });
  }
  const description: PasskeyKeyDescription = {
    ...await createKeyDescription(storageKey),
    passkey: { credential_id: credentialId, prf_salt: SIGN_IN_SALT },
  };
  await api.putAccountData(`${KEY_TYPE_PREFIX}${keyId}`, { ...description });
  return keyId;
};

const storeUnlock = async (api: PasskeyDeps['api'], secrets: [string, string][], credentialId: string, output: Bytes) => {
  const storageKey = await storageKeyFrom(output);
  let keyId: string;
  try {
    keyId = await writePasskeyKey(api, secrets, credentialId, storageKey);
  } finally {
    storageKey.fill(0);
  }
  const older = (await listPasskeyUnlocks(api)).filter((unlock) => unlock.credentialId === credentialId && unlock.keyId !== keyId);
  for (const unlock of older) await removePasskeyUnlock(api, unlock.keyId);
  return keyId;
};

export const enrollPasskeyUnlock = async (deps: PasskeyDeps, credentialIds: string[]) => {
  const { api, credentials = browserCredentials() } = deps;
  const secrets = await localSecrets(deps);
  const { credentialId, output } = await assertWithPrf(credentials, credentialIds, { eval: { first: createPrfSalt() } });
  if (!output) throw new PasskeyWithoutPrf();
  return storeUnlock(api, secrets, credentialId, output);
};

export const enrollCreatedPasskey = async (deps: PasskeyDeps, credentialId: string, salt: Bytes, output: Bytes) => {
  try {
    if (encodeBase64(salt) !== SIGN_IN_SALT) throw new PasskeyOpensNothing();
    return await storeUnlock(deps.api, await localSecrets(deps), credentialId, output);
  } finally {
    output.fill(0);
  }
};

export const removePasskeyUnlock = async (api: Pick<KeyApi, 'getAccountData' | 'putAccountData'>, keyId: string) => {
  if (keyId === await defaultKeyId(api)) throw new DefaultKeyKept();
  await api.putAccountData(`${KEY_TYPE_PREFIX}${keyId}`, {});
  for (const name of PROTECTED_SECRETS) {
    const current = await api.getAccountData(name);
    const encrypted = encryptedOf(current);
    if (!(keyId in encrypted)) continue;
    delete encrypted[keyId];
    await api.putAccountData(name, { ...current, encrypted });
  }
};

const preferSignInKeys = (unlocks: PasskeyUnlock[]) => unlocks.filter((unlock) => opensAtSignIn(unlock)
  || !unlocks.some((other) => other.credentialId === unlock.credentialId && opensAtSignIn(other)));

export const unlockWithPasskey = async (deps: PasskeyUnlockDeps, known?: PasskeyUnlock[]) => {
  const { credentials = browserCredentials() } = deps;
  const unlocks = preferSignInKeys(known?.length ? known : await listPasskeyUnlocks(deps.api));
  if (!unlocks.length) throw new PasskeyOpensNothing();
  const evalByCredential = Object.fromEntries(unlocks.map((unlock) => [unlock.credentialId, { first: decodeBase64(unlock.description.passkey.prf_salt) }]));
  const { credentialId, output } = await assertWithPrf(credentials, unlocks.map((unlock) => unlock.credentialId), { evalByCredential });
  if (!output) throw new PasskeyWithoutPrf();
  const storageKey = await storageKeyFrom(output);
  try {
    const unlock = unlocks.find((candidate) => candidate.credentialId === credentialId);
    if (!unlock || !await checkSecretStorageKey(storageKey, unlock.description)) throw new PasskeyOpensNothing();
    const imported = await restoreWithStorageKey(deps, unlock.keyId, storageKey);
    return await completeUnlock(deps, imported, () => new PasskeyOpensNothing());
  } finally {
    storageKey.fill(0);
  }
};

export const unlockAfterPasskeySignIn = async (deps: UnlockDeps, { credentialId, output }: SignInPrf) => {
  try {
    const unlock = (await listPasskeyUnlocks(deps.api)).find((candidate) => candidate.credentialId === credentialId && opensAtSignIn(candidate));
    if (!unlock) return null;
    const storageKey = await derivePasskeyStorageKey(output);
    try {
      if (!await checkSecretStorageKey(storageKey, unlock.description)) return null;
      return await completeUnlock(deps, await restoreWithStorageKey(deps, unlock.keyId, storageKey), () => new PasskeyOpensNothing());
    } finally {
      storageKey.fill(0);
    }
  } finally {
    output.fill(0);
  }
};
