import { describe, expect, it, vi } from 'vitest';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, sessionId, userId } from '../test/setupDevice';
import { protectedDevice, stageOf, useVerificationFlows, WAIT } from '../test/verificationHarness';
import { encryptText } from './encryptedChats';
import { isIdentityChanged } from './roomCrypto';
import { sendKeyRequests } from './sendKeyRequests';

const bobId = '@5c1e9a7d-2b4f-4e8a-8d3c-7f6a5b4c3d21:messenger';
const bobSession = 'd4b7f5e9-3bae-4ebd-8f60-9b8c7d6e5f43';
const bobNewSession = 'e5c8a6fa-4cbf-4fce-9a71-ac9d8e7f6a54';
const chatId = '6a1d0b3f-8c4e-4f2a-b7d9-0e3c5f7a9b24';
const localOf = (matrixId: string) => matrixId.slice(1, matrixId.indexOf(':'));

describe('verifying a contact', () => {
  const flowOf = useVerificationFlows();

  it('compares emoji with the contact, shows them verified and pauses on a changed identity until approved', async () => {
    const server = new FakeKeyServer();
    const anna = await protectedDevice(server, sessionId, userId);
    const ben = await protectedDevice(server, bobSession, bobId);
    const annaFlow = flowOf(anna);
    const benFlow = flowOf(ben);
    const pump = () => [anna, ben].forEach((owner) => owner.runtime.requestSync());

    expect(await annaFlow.contactTrust(localOf(bobId))).toBe('unverified');
    await benFlow.contactTrust(localOf(userId));
    const [id] = await annaFlow.verifyUser(localOf(bobId));
    expect(id).toBeDefined();

    await vi.waitFor(() => {
      pump();
      expect(benFlow.current().find((view) => view.id.endsWith(id.slice(id.indexOf('|'))))).toMatchObject({ own: false, weStarted: false, stage: 'requested' });
    }, WAIT);
    const benId = benFlow.current().find((view) => !view.weStarted)?.id ?? '';
    await benFlow.accept(benId);
    await vi.waitFor(() => {
      pump();
      expect([stageOf(annaFlow, id), stageOf(benFlow, benId)]).toEqual(['emoji', 'emoji']);
    }, WAIT);
    expect(annaFlow.current().find((view) => view.id === id)?.emoji).toEqual(benFlow.current().find((view) => view.id === benId)?.emoji);

    await annaFlow.confirm(id);
    await benFlow.confirm(benId);
    await vi.waitFor(() => {
      pump();
      expect([stageOf(annaFlow, id), stageOf(benFlow, benId)]).toEqual(['done', 'done']);
    }, WAIT);
    await vi.waitFor(async () => {
      pump();
      expect(await annaFlow.contactTrust(localOf(bobId))).toBe('verified');
    }, WAIT);

    const benAgain = await device(server, bobNewSession, bobId);
    server.reauth(bobNewSession);
    await benAgain.runtime.use(async (engine) => sendKeyRequests(engine, benAgain.api.send, await engine.bootstrapCrossSigning()));
    await vi.waitFor(async () => {
      anna.runtime.requestSync();
      expect(await annaFlow.contactTrust(localOf(bobId))).toBe('verified-changed');
    }, WAIT);
    const send = (body: string) => encryptText(anna.runtime, anna.api.send, chatId, [localOf(bobId)], { body });
    expect(isIdentityChanged(await send('paused').then(() => null, (error: unknown) => error))).toBe(true);

    await annaFlow.approveIdentity(localOf(bobId));
    expect(await annaFlow.contactTrust(localOf(bobId))).toBe('unverified');
    await expect(send('resumed')).resolves.toMatchObject({ envelope: { algorithm: 'm.megolm.v1.aes-sha2' } });
  }, 60_000);

  it('finds no device to compare with for a user without keys', async () => {
    const server = new FakeKeyServer();
    const anna = await protectedDevice(server, sessionId, userId);
    const annaFlow = flowOf(anna);
    expect(await annaFlow.contactTrust(localOf(bobId))).toBe('unknown');
    expect(await annaFlow.verifyUser(localOf(bobId))).toEqual([]);
  }, 60_000);
});
