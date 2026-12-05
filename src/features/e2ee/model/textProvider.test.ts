import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, otherSession, runtimes, sessionId, userId } from '../test/setupDevice';
import type { SessionModule } from './runtimeLoader';
import { protectHistory } from './setup';
import { restoreStoredSecrets } from './storedSecrets';
import { createTextProvider } from './textProvider';

const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const benSession = 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21';
const anna = userId.slice(1, userId.indexOf(':'));
const ben = benId.slice(1, benId.indexOf(':'));
const chatId = '5f0c9a2e-7b3d-4e1f-a6c8-9d2b4e6f8a13';

type Device = Awaited<ReturnType<typeof device>>;

const providerOf = (owner: Device) => createTextProvider(async () => ({ runtime: owner.runtime }) as unknown as SessionModule, owner.api);

const protect = async (server: FakeKeyServer, deviceId: string, owner: string) => {
  const created = await device(server, deviceId, owner);
  const recoveryKey = createRecoveryKey();
  await protectHistory({ runtime: created.runtime, api: created.api, reauth: async () => { server.reauth(deviceId); } }, recoveryKey);
  return { ...created, recoveryKey };
};

describe('encrypted text provider', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  it('gives its own user id and encrypts only when the runtime is ready', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await protect(server, sessionId, userId);
    await protect(server, benSession, benId);
    const provider = providerOf(annaDevice);

    const { envelope } = await provider.encrypt({ chatId, memberIds: [ben], body: 'hello' });

    expect(provider.ownUserId()).toBe(anna);
    expect(envelope.device_id).toBe(sessionId);
    await annaDevice.runtime.stop();
    await expect(provider.encrypt({ chatId, memberIds: [ben], body: 'again' })).rejects.toThrow();
  });

  it('restores the backup on a new device when a message waits for its key', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await protect(server, sessionId, userId);
    await protect(server, benSession, benId);
    const { envelope } = await providerOf(annaDevice).encrypt({ chatId, memberIds: [ben], body: 'from the backup' });
    const version = server.backups.get(userId)!.version;
    await vi.waitFor(() => expect(Object.keys(server.backupKeys(userId, version).rooms)).toHaveLength(1));
    const newDevice = await device(server, otherSession, userId);
    await restoreStoredSecrets(newDevice, annaDevice.recoveryKey, null, 'pending-key-id');
    const provider = providerOf(newDevice);
    const changed = vi.fn();
    provider.subscribe(changed);
    const read = { chatId, senderId: anna, messageId: 'm1', envelope };

    await expect(provider.read(read)).resolves.toEqual({ kind: 'waiting' });

    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    await expect(provider.read(read)).resolves.toMatchObject({ kind: 'text', text: 'from the backup', confirmed: false });
  });

  it('keeps the franking key only when the commitment opens with it', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await protect(server, sessionId, userId);
    const benDevice = await protect(server, benSession, benId);
    const { envelope, frankingCommitment } = await providerOf(annaDevice).encrypt({ chatId, memberIds: [ben], body: 'report me' });
    const provider = providerOf(benDevice);
    const read = { chatId, senderId: anna, messageId: 'm1', envelope };

    const opened = await vi.waitFor(async () => {
      benDevice.runtime.requestSync();
      const result = await provider.read({ ...read, commitment: frankingCommitment });
      expect(result.kind).toBe('text');
      return result;
    }, { timeout: 15_000, interval: 50 });

    expect(opened).toMatchObject({ kind: 'text', text: 'report me', frankingKey: expect.stringMatching(/^[A-Za-z0-9+/]{43}$/) });
    expect(await provider.read({ ...read, commitment: 'A'.repeat(43) })).not.toHaveProperty('frankingKey');
    expect(await provider.read(read)).not.toHaveProperty('frankingKey');
    expect(await provider.read(read)).toMatchObject({ kind: 'text', text: 'report me' });
  }, 60_000);
});

