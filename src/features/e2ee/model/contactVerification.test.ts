import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, runtimes, sessionId, userId } from '../test/setupDevice';
import { sendKeyRequests } from './sendKeyRequests';
import { protectHistory } from './setup';
import { createVerificationFlow, type VerificationFlow } from './verificationFlow';

type Device = Awaited<ReturnType<typeof device>>;

const WAIT = { timeout: 15_000, interval: 50 };
const bobId = '@5c1e9a7d-2b4f-4e8a-8d3c-7f6a5b4c3d21:messenger';
const bobSession = 'd4b7f5e9-3bae-4ebd-8f60-9b8c7d6e5f43';
const bobNewSession = 'e5c8a6fa-4cbf-4fce-9a71-ac9d8e7f6a54';
const localOf = (matrixId: string) => matrixId.slice(1, matrixId.indexOf(':'));
const stops: (() => void)[] = [];

const protectedDevice = async (server: FakeKeyServer, deviceId: string, owner: string) => {
  const created = await device(server, deviceId, owner);
  await protectHistory({ runtime: created.runtime, api: created.api, reauth: async () => { server.reauth(deviceId); } }, createRecoveryKey());
  return created;
};

const flowOf = (owner: Device) => {
  const flow = createVerificationFlow(owner.runtime, owner.api);
  stops.push(flow.start());
  return flow;
};

const stageOf = (flow: VerificationFlow, id: string) => flow.current().find((view) => view.id === id)?.stage;

describe('verifying a contact', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    stops.splice(0).forEach((stop) => stop());
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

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

    await annaFlow.approveIdentity(localOf(bobId));
    const after = await annaFlow.contactTrust(localOf(bobId));
    if (after === 'changed') await annaFlow.approveIdentity(localOf(bobId));
    expect(await annaFlow.contactTrust(localOf(bobId))).toBe('unverified');
  }, 60_000);

  it('finds no device to compare with for a user without keys', async () => {
    const server = new FakeKeyServer();
    const anna = await protectedDevice(server, sessionId, userId);
    const annaFlow = flowOf(anna);
    expect(await annaFlow.contactTrust(localOf(bobId))).toBe('unknown');
    expect(await annaFlow.verifyUser(localOf(bobId))).toEqual([]);
  }, 60_000);
});
