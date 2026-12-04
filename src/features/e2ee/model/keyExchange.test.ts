import {
  DecryptedToDeviceEvent,
  DeviceId,
  DeviceLists,
  initAsync,
  OlmMachine,
  UserId,
} from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { flushOutgoingRequests, signingKeysHttpRequest } from './keyRequests';

const aliceId = '@0b6a2a9e-3f7e-4c41-9d0b-5d7f3f1e2a10:messenger';
const bobId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const aliceDevice = 'a1f4c2d6-0e7b-4b8a-9c3d-6e5f4a3b2c10';
const bobDevice = 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21';

type Peer = { userId: string; deviceId: string; machine: OlmMachine };

let server: FakeKeyServer;
const machines: OlmMachine[] = [];

async function peer(userId: string, deviceId: string): Promise<Peer> {
  const machine = await OlmMachine.initialize(new UserId(userId), new DeviceId(deviceId));
  machines.push(machine);
  return { userId, deviceId, machine };
}

async function flush(p: Peer) {
  return flushOutgoingRequests(p.machine, server.transportFor(p.userId, p.deviceId));
}

async function sync(p: Peer) {
  const response = server.sync(p.userId, p.deviceId);
  const processed = await p.machine.receiveSyncChanges(
    JSON.stringify(response.to_device.events),
    new DeviceLists(response.device_lists.changed.map((id) => new UserId(id))),
    new Map(Object.entries(response.device_one_time_keys_count)),
    new Set(response.device_unused_fallback_key_types),
  );
  await flush(p);
  return processed;
}

describe('key exchange against the Matrix-shaped key API', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(() => {
    for (const machine of machines.splice(0)) machine.close();
  });

  it('uploads device keys and one-time keys for a new session', async () => {
    server = new FakeKeyServer();
    const alice = await peer(aliceId, aliceDevice);

    await flush(alice);

    expect(server.oneTimeKeyCount(aliceId, aliceDevice)).toBeGreaterThan(0);
    expect(server.requests[0]).toMatchObject({ method: 'POST', path: '/api/v2/e2ee/keys/upload' });
  });

  it('sends an Olm-encrypted to-device message that the other session decrypts', async () => {
    server = new FakeKeyServer();
    const alice = await peer(aliceId, aliceDevice);
    const bob = await peer(bobId, bobDevice);
    await flush(alice);
    await flush(bob);

    await alice.machine.updateTrackedUsers([new UserId(bobId)]);
    await bob.machine.updateTrackedUsers([new UserId(aliceId)]);
    await flush(alice);
    await flush(bob);

    const claim = await alice.machine.getMissingSessions([new UserId(bobId)]);
    expect(claim).toBeTruthy();
    const before = server.oneTimeKeyCount(bobId, bobDevice);
    await flush(alice);
    if (claim) {
      const response = await server.transportFor(aliceId, aliceDevice)({
        method: 'POST',
        path: '/api/v2/e2ee/keys/claim',
        body: claim.body,
      });
      await alice.machine.markRequestAsSent(claim.id, claim.type, response);
    }
    expect(server.oneTimeKeyCount(bobId, bobDevice)).toBe(before - 1);

    const device = await alice.machine.getDevice(new UserId(bobId), new DeviceId(bobDevice));
    expect(device).toBeTruthy();
    const content = await device!.encryptToDeviceEvent('io.messenger.e2ee.ping', { ping: 'hello' });
    await server.transportFor(aliceId, aliceDevice)({
      method: 'PUT',
      path: '/api/v2/e2ee/to-device/m.room.encrypted/txn-1',
      body: JSON.stringify({ messages: { [bobId]: { [bobDevice]: JSON.parse(content) } } }),
    });

    const processed = await sync(bob);
    const decrypted = processed.find((event) => event instanceof DecryptedToDeviceEvent) as
      | DecryptedToDeviceEvent
      | undefined;
    expect(decrypted).toBeTruthy();
    const raw = JSON.parse(decrypted!.rawEvent) as { type: string; sender: string; content: { ping: string } };
    expect(raw).toMatchObject({ type: 'io.messenger.e2ee.ping', sender: aliceId, content: { ping: 'hello' } });
  });

  it('publishes cross-signing keys that another user sees after a device-list change', async () => {
    server = new FakeKeyServer();
    const alice = await peer(aliceId, aliceDevice);
    const bob = await peer(bobId, bobDevice);
    await flush(alice);
    await flush(bob);
    await bob.machine.updateTrackedUsers([new UserId(aliceId)]);
    await sync(bob);

    const bootstrap = await alice.machine.bootstrapCrossSigning(true);
    const transport = server.transportFor(aliceId, aliceDevice);
    if (bootstrap.uploadKeysRequest) {
      await transport({ method: 'POST', path: '/api/v2/e2ee/keys/upload', body: bootstrap.uploadKeysRequest.body });
    }
    await transport(signingKeysHttpRequest(bootstrap.uploadSigningKeysRequest));
    await transport({
      method: 'POST',
      path: '/api/v2/e2ee/keys/signatures/upload',
      body: bootstrap.uploadSignaturesRequest.body,
    });

    const status = await alice.machine.crossSigningStatus();
    expect(status.hasMaster && status.hasSelfSigning && status.hasUserSigning).toBe(true);

    await sync(bob);
    const identity = await bob.machine.getIdentity(new UserId(aliceId));
    expect(identity).toBeTruthy();
    const aliceOnBob = await bob.machine.getDevice(new UserId(aliceId), new DeviceId(aliceDevice));
    expect(aliceOnBob?.isCrossSignedByOwner()).toBe(true);
    expect(aliceOnBob?.isCrossSigningTrusted()).toBe(false);
  });
});
