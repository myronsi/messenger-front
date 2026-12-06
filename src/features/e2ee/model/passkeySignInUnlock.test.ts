import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { HISTORY_UNLOCK_PRF_SALT } from '@/shared/auth/historyUnlockPrf';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, otherSession, runtimes, userId } from '../test/setupDevice';
import {
  createPrfSalt, enrollCreatedPasskey, enrollPasskeyUnlock, listPasskeyUnlocks, opensAtSignIn, unlockAfterPasskeySignIn, unlockWithPasskey,
  type PasskeyCredentials,
} from './passkeyUnlock';
import type { KeyApi } from './keyApi';
import { encodeBase64 } from './secretStorage';
import { protectHistory, SECRET_NAMES } from './setup';

const CREDENTIAL = Uint8Array.from([7, 7, 7, 1, 2, 3]);
const CREDENTIAL_ID = 'BwcHAQID';
const SECRET = Uint8Array.from({ length: 32 }, (_, index) => index * 3);
const OLD_SALT = Uint8Array.from({ length: 32 }, (_, index) => 200 - index);
const SECRETS = [SECRET_NAMES.master, SECRET_NAMES.selfSigning, SECRET_NAMES.userSigning, SECRET_NAMES.backup];

type Account = Pick<KeyApi, 'getAccountData' | 'putAccountData'>;
type PrfInput = { first: BufferSource; second?: BufferSource };

const bytesOf = (source: BufferSource) => (ArrayBuffer.isView(source)
  ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
  : new Uint8Array(source));

const prf = async (salt: BufferSource) => {
  const joined = new Uint8Array([...SECRET, ...bytesOf(salt)]);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', joined));
};

const answer = (results: Record<string, ArrayBuffer>) => ({
  rawId: CREDENTIAL.buffer.slice(0), getClientExtensionResults: () => ({ prf: { results } }),
}) as unknown as PublicKeyCredential;

const passkey = () => {
  const get = vi.fn(async (options?: CredentialRequestOptions) => {
    const asked = options?.publicKey?.extensions?.prf as { eval?: PrfInput; evalByCredential?: Record<string, PrfInput> };
    const input = asked.eval ?? asked.evalByCredential![CREDENTIAL_ID];
    const results: Record<string, ArrayBuffer> = { first: (await prf(input.first)).buffer };
    if (input.second) results.second = (await prf(input.second)).buffer;
    return answer(results);
  });
  return { credentials: { get } as PasskeyCredentials, get };
};

const oldStylePasskey = { get: async () => answer({ first: (await prf(OLD_SALT)).buffer }) } as PasskeyCredentials;

const signInPrf = async () => ({ credentialId: CREDENTIAL_ID, output: await prf(HISTORY_UNLOCK_PRF_SALT) });

const toOldRegistration = async (api: Account, keyId: string) => {
  for (const name of SECRETS) {
    const current = await api.getAccountData(name) as { encrypted: Record<string, unknown> };
    const { [keyId]: entry, ...rest } = current.encrypted;
    await api.putAccountData(name, { ...current, encrypted: { ...rest, passkey_old: entry } });
  }
  const description = await api.getAccountData(`m.secret_storage.key.${keyId}`) as { passkey: object };
  await api.putAccountData('m.secret_storage.key.passkey_old', { ...description, passkey: { ...description.passkey, prf_salt: encodeBase64(OLD_SALT) } });
  await api.putAccountData(`m.secret_storage.key.${keyId}`, {});
};

const protectedAccount = async () => {
  const server = new FakeKeyServer();
  const first = await device(server, otherSession);
  await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => { server.reauth(otherSession); } }, createRecoveryKey());
  server.reauth(otherSession);
  return { server, first };
};

const holdsKeys = (runtime: Awaited<ReturnType<typeof device>>['runtime']) => runtime.use((engine, id) => engine.keptCrossSigning(id));

describe('history unlock inside the passkey sign-in', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  it('unlocks a new device with the PRF result of the sign-in, with no second prompt, and wipes it', async () => {
    const { server, first } = await protectedAccount();
    await enrollPasskeyUnlock({ ...first, credentials: passkey().credentials }, [CREDENTIAL_ID]);
    const second = await device(server);
    const held = await signInPrf();

    const restored = await unlockAfterPasskeySignIn(second, held);

    expect(Object.keys(restored ?? {}).sort()).toEqual(['backup', 'crossSigning']);
    await expect(holdsKeys(second.runtime)).resolves.not.toBeNull();
    expect(held.output.every((byte) => byte === 0)).toBe(true);
  });

  it('unlocks at sign-in with a passkey added at sign-up, the same registration as one added in Settings', async () => {
    const { server, first } = await protectedAccount();
    const salt = createPrfSalt();
    const created = await enrollCreatedPasskey(first, CREDENTIAL_ID, salt, await prf(salt));
    const [unlock] = await listPasskeyUnlocks(first.api);
    expect(opensAtSignIn(unlock)).toBe(true);
    await expect(enrollPasskeyUnlock({ ...first, credentials: passkey().credentials }, [CREDENTIAL_ID])).resolves.toBe(created);
    await expect(listPasskeyUnlocks(first.api)).resolves.toHaveLength(1);

    const second = await device(server);
    await expect(unlockAfterPasskeySignIn(second, await signInPrf())).resolves.toEqual(expect.objectContaining({ crossSigning: expect.anything() }));
    await expect(holdsKeys(second.runtime)).resolves.not.toBeNull();
  });

  it('signs in as before when the passkey is not registered for unlock or its result does not match', async () => {
    const { server, first } = await protectedAccount();
    await enrollPasskeyUnlock({ ...first, credentials: passkey().credentials }, [CREDENTIAL_ID]);
    const second = await device(server);

    await expect(unlockAfterPasskeySignIn(second, { credentialId: 'b3RoZXI', output: await prf(HISTORY_UNLOCK_PRF_SALT) })).resolves.toBeNull();
    await expect(unlockAfterPasskeySignIn(second, { credentialId: CREDENTIAL_ID, output: await prf(OLD_SALT) })).resolves.toBeNull();
    await expect(holdsKeys(second.runtime)).resolves.toBeNull();
  });

  it('keeps an older registration with its own salt working and replaces it when the passkey is added again', async () => {
    const { server, first } = await protectedAccount();
    const keyId = await enrollPasskeyUnlock({ ...first, credentials: oldStylePasskey }, [CREDENTIAL_ID]);
    await toOldRegistration(first.api, keyId);
    const [old] = await listPasskeyUnlocks(first.api);
    expect(opensAtSignIn(old)).toBe(false);

    const second = await device(server);
    await expect(unlockAfterPasskeySignIn(second, await signInPrf())).resolves.toBeNull();
    await expect(unlockWithPasskey({ ...second, credentials: passkey().credentials }))
      .resolves.toEqual(expect.objectContaining({ crossSigning: expect.anything() }));

    await expect(enrollPasskeyUnlock({ ...first, credentials: passkey().credentials }, [CREDENTIAL_ID])).resolves.toBe(keyId);
    const after = await listPasskeyUnlocks(first.api);
    expect(after.map((unlock) => [unlock.keyId === keyId, opensAtSignIn(unlock)])).toEqual([[true, true]]);
    expect(server.getAccountData(userId, 'm.secret_storage.key.passkey_old')).toEqual({});

    const third = await device(server, 'e5c8a0f2-4b1d-4f6e-8a9b-1c2d3e4f5a60');
    await expect(unlockAfterPasskeySignIn(third, await signInPrf())).resolves.toEqual(expect.objectContaining({ crossSigning: expect.anything() }));
  });
});
