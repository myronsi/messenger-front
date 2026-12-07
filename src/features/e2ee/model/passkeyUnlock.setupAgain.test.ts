import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, otherSession, runtimes, sessionId, userId } from '../test/setupDevice';
import { enrollPasskeyUnlock, listPasskeyUnlocks, type PasskeyCredentials } from './passkeyUnlock';
import { protectHistory, SECRET_NAMES } from './setup';

const PRF_OUTPUT = Uint8Array.from({ length: 32 }, (_, index) => index);
const CREDENTIAL = Uint8Array.from([7, 7, 7, 1, 2, 3]);
const CREDENTIAL_ID = 'BwcHAQID';

const fakePasskey = (): PasskeyCredentials => ({
  get: vi.fn(async () => ({
    rawId: CREDENTIAL.buffer.slice(0),
    getClientExtensionResults: () => ({ prf: { results: { first: new Uint8Array(PRF_OUTPUT).buffer } } }),
  }) as unknown as PublicKeyCredential),
} as PasskeyCredentials);

const withPasskeyUnlock = async () => {
  const server = new FakeKeyServer();
  const first = await device(server, otherSession);
  const reauth = async () => { server.reauth(otherSession); };
  await protectHistory({ runtime: first.runtime, api: first.api, reauth }, createRecoveryKey());
  server.reauth(otherSession);
  const keyId = await enrollPasskeyUnlock({ ...first, credentials: fakePasskey() }, [CREDENTIAL_ID]);
  return { server, first, reauth, keyId };
};

const secretKeys = (server: FakeKeyServer, name: string) => Object.keys((server.getAccountData(userId, name) as { encrypted: object }).encrypted);

describe('passkey unlocks when protection is set up again (L138)', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  it('keeps the passkey unlock when the secrets stay the same', async () => {
    const { server, first, reauth, keyId } = await withPasskeyUnlock();

    await protectHistory({ runtime: first.runtime, api: first.api, reauth }, createRecoveryKey());

    expect((await listPasskeyUnlocks(first.api)).map((unlock) => unlock.keyId)).toEqual([keyId]);
    for (const name of Object.values(SECRET_NAMES)) expect(secretKeys(server, name)).toContain(keyId);
  }, 60_000);

  it('removes the passkey key description when new secrets replace the old ones, so no orphan stays', async () => {
    const { server, keyId } = await withPasskeyUnlock();
    const second = await device(server);

    await protectHistory({ runtime: second.runtime, api: second.api, reauth: async () => { server.reauth(sessionId); } }, createRecoveryKey());

    expect(server.getAccountData(userId, `m.secret_storage.key.${keyId}`)).toEqual({});
    expect(await listPasskeyUnlocks(second.api)).toEqual([]);
    for (const name of Object.values(SECRET_NAMES)) expect(secretKeys(server, name)).not.toContain(keyId);
  }, 60_000);
});
