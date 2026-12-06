import { describe, expect, it, vi } from 'vitest';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, sessionId, userId } from '../test/setupDevice';
import { protectedDevice, useVerificationFlows, verifyContact, WAIT } from '../test/verificationHarness';
import { decryptEnvelopes, encryptText, type Envelope, type ReadResult } from './encryptedChats';
import { changedGroupMembers, trackGroupMembers } from './groupKeys';
import { isIdentityChanged } from './roomCrypto';
import { sendKeyRequests } from './sendKeyRequests';

const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const caraId = '@2d8f6b4a-9c1e-4a7d-b3f5-6e8a0c2d4f61:messenger';
const benSession = 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21';
const caraSession = 'e7a1c3f5-4b2d-4e6a-9c8f-1d3b5a7e9c42';
const caraNewSession = 'f8b2d4a6-5c3e-4f7b-8d9a-2e4c6b8f0d53';
const localOf = (matrixId: string) => matrixId.slice(1, matrixId.indexOf(':'));
const anna = localOf(userId);
const ben = localOf(benId);
const cara = localOf(caraId);
const chatId = '7300000000000000001';

type Device = Awaited<ReturnType<typeof device>>;

const readAs = (reader: Device, senderId: string, messageId: string, envelope: Envelope) => decryptEnvelopes(reader.runtime, reader.api.send, [{
  chatId, senderId, messageId, sentAt: '2026-12-06T10:00:00Z', envelope,
}]).then(([result]) => result);

const readSoon = async (reader: Device, senderId: string, messageId: string, envelope: Envelope) => {
  let result: ReadResult = { kind: 'waiting' };
  await vi.waitFor(async () => {
    reader.runtime.requestSync();
    result = await readAs(reader, senderId, messageId, envelope);
    expect(result.kind).toBe('text');
  }, WAIT);
  return result;
};

const group = async (server: FakeKeyServer) => {
  const annaDevice = await protectedDevice(server, sessionId, userId);
  const benDevice = await protectedDevice(server, benSession, benId);
  const caraDevice = await protectedDevice(server, caraSession, caraId);
  return { annaDevice, benDevice, caraDevice };
};

describe('encrypted groups', () => {
  const flowOf = useVerificationFlows();

  it('shares to every member, and a removed member cannot read the next message of any sender', async () => {
    const server = new FakeKeyServer();
    const { annaDevice, benDevice, caraDevice } = await group(server);

    await trackGroupMembers(annaDevice.runtime, annaDevice.api.send, [ben, cara]);
    const first = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben, cara], { body: 'hello all' });
    await expect(readSoon(benDevice, anna, 'm1', first.envelope)).resolves.toMatchObject({ kind: 'text', text: 'hello all' });
    await expect(readSoon(caraDevice, anna, 'm1', first.envelope)).resolves.toMatchObject({ kind: 'text', text: 'hello all' });
    const fromBen = await encryptText(benDevice.runtime, benDevice.api.send, chatId, [anna, cara], { body: 'hi from Ben' });
    await expect(readSoon(caraDevice, ben, 'm2', fromBen.envelope)).resolves.toMatchObject({ kind: 'text', text: 'hi from Ben' });

    const afterLeave = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: 'Cara left' });
    const benAfterLeave = await encryptText(benDevice.runtime, benDevice.api.send, chatId, [anna], { body: 'Ben after Cara left' });

    expect(afterLeave.envelope.session_id).not.toBe(first.envelope.session_id);
    expect(benAfterLeave.envelope.session_id).not.toBe(fromBen.envelope.session_id);
    await expect(readSoon(benDevice, anna, 'm3', afterLeave.envelope)).resolves.toMatchObject({ kind: 'text', text: 'Cara left' });
    await expect(readSoon(annaDevice, ben, 'm4', benAfterLeave.envelope)).resolves.toMatchObject({ kind: 'text', text: 'Ben after Cara left' });
    caraDevice.runtime.requestSync();
    await expect(readAs(caraDevice, anna, 'm3', afterLeave.envelope)).resolves.toEqual({ kind: 'waiting' });
    await expect(readAs(caraDevice, ben, 'm4', benAfterLeave.envelope)).resolves.toEqual({ kind: 'waiting' });
  }, 120_000);

  it('makes a new session when a member deletes a device', async () => {
    const server = new FakeKeyServer();
    const { annaDevice, benDevice } = await group(server);
    const first = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben, cara], { body: 'before' });
    const same = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben, cara], { body: 'same session' });
    expect(same.envelope.session_id).toBe(first.envelope.session_id);

    server.deleteDevice(caraId, caraSession);
    let next = first;
    await vi.waitFor(async () => {
      annaDevice.runtime.requestSync();
      next = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben, cara], { body: 'after delete' });
      expect(next.envelope.session_id).not.toBe(first.envelope.session_id);
    }, WAIT);
    await expect(readSoon(benDevice, anna, 'm2', next.envelope)).resolves.toMatchObject({ kind: 'text', text: 'after delete' });
  }, 120_000);

  it('pauses sending in the group when a verified member changes identity, until it is approved (E3)', async () => {
    const server = new FakeKeyServer();
    const { annaDevice, benDevice, caraDevice } = await group(server);
    const annaFlow = await verifyContact(flowOf, annaDevice, caraDevice, caraId, userId);
    await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben, cara], { body: 'before the change' });

    const caraAgain = await device(server, caraNewSession, caraId);
    server.reauth(caraNewSession);
    await caraAgain.runtime.use(async (engine) => sendKeyRequests(engine, caraAgain.api.send, await engine.bootstrapCrossSigning()));
    await vi.waitFor(async () => {
      annaDevice.runtime.requestSync();
      expect(await annaFlow.contactTrust(cara)).toBe('verified-changed');
    }, WAIT);

    const paused = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben, cara], { body: 'paused' }).then(() => null, (error: unknown) => error);
    expect(isIdentityChanged(paused)).toBe(true);
    await expect(changedGroupMembers(annaDevice.runtime, [ben, cara])).resolves.toEqual([cara]);

    await annaFlow.approveIdentity(cara);
    const resumed = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben, cara], { body: 'resumed' });
    await expect(readSoon(benDevice, anna, 'm2', resumed.envelope)).resolves.toMatchObject({ kind: 'text', text: 'resumed' });
    await expect(changedGroupMembers(annaDevice.runtime, [ben, cara])).resolves.toEqual([]);
  }, 120_000);
});
