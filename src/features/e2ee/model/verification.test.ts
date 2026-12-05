import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, otherSession, runtimes, sessionId, userId } from '../test/setupDevice';
import { protectHistory, readProtection } from './setup';
import { RecoveryKeyOpensNothing, unlockWithRecoveryKey } from './unlockDevice';
import { createVerificationFlow, type VerificationFlow } from './verificationFlow';

type Device = Awaited<ReturnType<typeof device>>;

const WAIT = { timeout: 15_000, interval: 50 };
const stops: (() => void)[] = [];

const protectedDevice = async (server: FakeKeyServer) => {
  const created = await device(server, sessionId, userId);
  const recoveryKey = createRecoveryKey();
  await protectHistory({ runtime: created.runtime, api: created.api, reauth: async () => { server.reauth(sessionId); } }, recoveryKey);
  return { ...created, recoveryKey };
};

const flowOf = (owner: Device) => {
  const flow = createVerificationFlow(owner.runtime, owner.api);
  stops.push(flow.start());
  return flow;
};

const stageOf = (flow: VerificationFlow, id: string) => flow.current().find((view) => view.id === id)?.stage;

describe('verifying a new device of the same user', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    stops.splice(0).forEach((stop) => stop());
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  it('compares emoji, cross-signs the new device and hands over the secrets', async () => {
    const server = new FakeKeyServer();
    const old = await protectedDevice(server);
    const fresh = await device(server, otherSession, userId);
    const oldFlow = flowOf(old);
    const newFlow = flowOf(fresh);
    const pump = () => [old, fresh].forEach((owner) => owner.runtime.requestSync());
    expect(await readProtection({ runtime: fresh.runtime, api: fresh.api })).toBe('other-device');

    const id = await newFlow.verifyThisDevice();
    await vi.waitFor(() => {
      pump();
      expect(oldFlow.current().find((view) => view.id === id)).toMatchObject({ own: true, weStarted: false, stage: 'requested', deviceId: otherSession });
    }, WAIT);
    await oldFlow.accept(id);
    await vi.waitFor(() => {
      pump();
      expect([stageOf(newFlow, id), stageOf(oldFlow, id)]).toEqual(['emoji', 'emoji']);
    }, WAIT);
    const shown = newFlow.current().find((view) => view.id === id)?.emoji;
    expect(shown).toHaveLength(7);
    expect(oldFlow.current().find((view) => view.id === id)?.emoji).toEqual(shown);

    await newFlow.confirm(id);
    await oldFlow.confirm(id);
    await vi.waitFor(() => {
      pump();
      expect([stageOf(newFlow, id), stageOf(oldFlow, id)]).toEqual(['done', 'done']);
    }, WAIT);
    await vi.waitFor(async () => {
      pump();
      await newFlow.refresh();
      expect(await readProtection({ runtime: fresh.runtime, api: fresh.api })).toBe('on');
    }, WAIT);
    expect(await fresh.runtime.use((engine) => engine.ownDeviceVerified())).toBe(true);
  }, 60_000);

  it('stops on both devices when the emoji do not match', async () => {
    const server = new FakeKeyServer();
    const old = await protectedDevice(server);
    const fresh = await device(server, otherSession, userId);
    const oldFlow = flowOf(old);
    const newFlow = flowOf(fresh);
    const pump = () => [old, fresh].forEach((owner) => owner.runtime.requestSync());

    const id = await newFlow.verifyThisDevice();
    await vi.waitFor(() => { pump(); expect(stageOf(oldFlow, id)).toBe('requested'); }, WAIT);
    await oldFlow.accept(id);
    await vi.waitFor(() => { pump(); expect(stageOf(oldFlow, id)).toBe('emoji'); }, WAIT);
    await oldFlow.cancel(id);

    await vi.waitFor(() => { pump(); expect([stageOf(newFlow, id), stageOf(oldFlow, id)]).toEqual(['cancelled', 'cancelled']); }, WAIT);
    expect(await fresh.runtime.use((engine) => engine.ownDeviceVerified())).toBe(false);
  }, 60_000);

  it('unlocks a new device with the recovery key and refuses a wrong one', async () => {
    const server = new FakeKeyServer();
    const old = await protectedDevice(server);
    const fresh = await device(server, otherSession, userId);

    await expect(unlockWithRecoveryKey(fresh, createRecoveryKey())).rejects.toBeInstanceOf(RecoveryKeyOpensNothing);
    await unlockWithRecoveryKey(fresh, old.recoveryKey);

    expect(await readProtection({ runtime: fresh.runtime, api: fresh.api })).toBe('on');
    await vi.waitFor(async () => {
      [old, fresh].forEach((owner) => owner.runtime.requestSync());
      expect(await fresh.runtime.use((engine) => engine.ownDeviceVerified())).toBe(true);
    }, WAIT);
  }, 60_000);
});
