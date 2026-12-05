import { DecryptedToDeviceEvent, DeviceId, DeviceLists, initAsync, OlmMachine, UserId } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { sendKeyRequests } from './sendKeyRequests';
import { createCryptoEngine, type CryptoEngine } from './engine';

const aliceId = '@0b6a2a9e-3f7e-4c41-9d0b-5d7f3f1e2a10:messenger';
const bobId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const aliceDevice = 'a1f4c2d6-0e7b-4b8a-9c3d-6e5f4a3b2c10';
const bobDevice = 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21';

type Peer = { userId: string; deviceId: string; machine: OlmMachine; engine: CryptoEngine; since: string | null };

let server: FakeKeyServer;
const peers: Peer[] = [];

async function peer(userId: string, deviceId: string): Promise<Peer> {
  const machine = await OlmMachine.initialize(new UserId(userId), new DeviceId(deviceId));
  const created = { userId, deviceId, machine, engine: createCryptoEngine(machine), since: null };
  peers.push(created);
  return created;
}

async function flush(p: Peer) {
  for (;;) {
    const requests = await p.engine.outgoing();
    if (!requests.length) return;
    await sendKeyRequests(p.engine, server.senderFor(p.userId, p.deviceId), requests);
  }
}

async function sync(p: Peer) {
  const response = server.sync(p.userId, p.deviceId, p.since);
  p.since = response.next_batch;
  await p.engine.receiveSync(response);
  await flush(p);
  return response;
}

describe('key exchange against the Matrix-shaped key API', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    for (const p of peers.splice(0)) await p.engine.close();
  });

  it('uploads device keys and signed_curve25519 one-time keys for a new session', async () => {
    server = new FakeKeyServer();
    const alice = await peer(aliceId, aliceDevice);

    await flush(alice);

    expect(server.oneTimeKeyCount(aliceId, aliceDevice)).toBeGreaterThan(0);
    expect(server.calls[0]).toMatchObject({ kind: 'keys-upload' });
  });

  it('sends an Olm-encrypted to-device message that the other session decrypts', async () => {
    server = new FakeKeyServer();
    const alice = await peer(aliceId, aliceDevice);
    const bob = await peer(bobId, bobDevice);
    await flush(alice);
    await flush(bob);
    await sync(bob);
    await alice.engine.trackUsers([bobId]);
    await flush(alice);

    const claim = await alice.machine.getMissingSessions([new UserId(bobId)]);
    expect(claim).toBeTruthy();
    const before = server.oneTimeKeyCount(bobId, bobDevice);
    await sendKeyRequests(alice.engine, server.senderFor(aliceId, aliceDevice), [
      { id: claim!.id, type: claim!.type, call: { kind: 'keys-claim', body: claim!.body } },
    ]);
    expect(server.oneTimeKeyCount(bobId, bobDevice)).toBe(before - 1);

    const device = await alice.machine.getDevice(new UserId(bobId), new DeviceId(bobDevice));
    const content = await device!.encryptToDeviceEvent('io.messenger.e2ee.ping', { ping: 'hello' });
    await server.senderFor(aliceId, aliceDevice)({
      kind: 'to-device', eventType: 'm.room.encrypted', txnId: 'txn-1',
      body: JSON.stringify({ messages: { [bobId]: { [bobDevice]: JSON.parse(content) } } }),
    });

    const response = server.sync(bobId, bobDevice, bob.since);
    const processed = await bob.machine.receiveSyncChanges(
      JSON.stringify(response.to_device.events), new DeviceLists(),
      new Map(Object.entries(response.device_one_time_keys_count)), new Set(response.device_unused_fallback_key_types),
    );
    const decrypted = processed.find((event) => event instanceof DecryptedToDeviceEvent) as DecryptedToDeviceEvent | undefined;
    expect(JSON.parse(decrypted!.rawEvent)).toMatchObject({ type: 'io.messenger.e2ee.ping', sender: aliceId, content: { ping: 'hello' } });
  });

  it('publishes cross-signing keys that another user sees after a device-list change', async () => {
    server = new FakeKeyServer();
    const alice = await peer(aliceId, aliceDevice);
    const bob = await peer(bobId, bobDevice);
    await flush(alice);
    await flush(bob);
    await bob.engine.trackUsers([aliceId]);
    await sync(bob);

    await sendKeyRequests(alice.engine, server.senderFor(aliceId, aliceDevice), await alice.engine.bootstrapCrossSigning());

    expect((await alice.engine.status()).crossSigning).toBe(true);
    expect(await alice.engine.exportCrossSigning()).toEqual({
      master: expect.any(String), selfSigning: expect.any(String), userSigning: expect.any(String),
    });
    await sync(bob);
    const aliceOnBob = await bob.machine.getDevice(new UserId(aliceId), new DeviceId(aliceDevice));
    expect(aliceOnBob?.isCrossSignedByOwner()).toBe(true);
    expect(aliceOnBob?.isCrossSigningTrusted()).toBe(false);
  });

  it('signs a backup with the device and master keys and turns it on for the new version', async () => {
    server = new FakeKeyServer();
    const alice = await peer(aliceId, aliceDevice);
    await flush(alice);
    await sendKeyRequests(alice.engine, server.senderFor(aliceId, aliceDevice), await alice.engine.bootstrapCrossSigning());

    const backup = await alice.engine.prepareBackup();
    const version = server.createBackup(aliceId, aliceDevice, backup.algorithm, backup.authData);
    await alice.engine.activateBackup(version);

    expect(backup.algorithm).toBe('m.megolm_backup.v1.curve25519-aes-sha2');
    const signatures = (backup.authData.signatures as Record<string, Record<string, string>>)[aliceId];
    expect(Object.keys(signatures)).toHaveLength(2);
    expect(signatures).toHaveProperty(`ed25519:${aliceDevice}`);
    expect((await alice.engine.status()).backupVersion).toBe(version);
    expect((await alice.machine.verifyBackup({ algorithm: backup.algorithm, auth_data: backup.authData })).trusted()).toBe(true);
  });
});
