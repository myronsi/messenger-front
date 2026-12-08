import { describe, expect, it, vi } from 'vitest';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { fakeLocks, memoryEngines, memoryStoreKeys, serverApi, timers } from '../test/fakeRuntime';
import { device, otherSession, runtimes, userId } from '../test/setupDevice';
import { protectedDevice, stageOf, useVerificationFlows, WAIT } from '../test/verificationHarness';
import { createCryptoRuntime } from './cryptoRuntime';
import type { KeyCall } from './keyRequests';
import { readProtection } from './setup';

type Device = Awaited<ReturnType<typeof device>>;

const loggingServer = (events: string[]) => {
  const server = new FakeKeyServer();
  const senderFor = server.senderFor.bind(server);
  server.senderFor = (owner: string, deviceId: string) => {
    const send = senderFor(owner, deviceId);
    return async (call: KeyCall) => {
      if (call.kind === 'to-device' && deviceId === otherSession) events.push(call.eventType);
      return send(call);
    };
  };
  return server;
};

type FlowOf = ReturnType<typeof useVerificationFlows>;

const compareEmoji = async (flowOf: FlowOf, server: FakeKeyServer, events: string[]) => {
  const old = await protectedDevice(server);
  const fresh = await device(server, otherSession, userId);
  const oldFlow = flowOf(old);
  const newFlow = flowOf(fresh);
  const pump = () => [old, fresh].forEach((owner) => owner.runtime.requestSync());
  const id = await newFlow.verifyThisDevice();
  await vi.waitFor(() => { pump(); expect(stageOf(oldFlow, id)).toBe('requested'); }, WAIT);
  await oldFlow.accept(id);
  await vi.waitFor(() => { pump(); expect(stageOf(newFlow, id)).toBe('ready'); }, WAIT);
  await newFlow.useEmoji(id);
  await vi.waitFor(() => { pump(); expect([stageOf(newFlow, id), stageOf(oldFlow, id)]).toEqual(['emoji', 'emoji']); }, WAIT);
  newFlow.subscribe(() => { if (stageOf(newFlow, id) === 'done' && !events.includes('shown done')) events.push('shown done'); });
  await oldFlow.confirm(id);
  await newFlow.confirm(id);
  await vi.waitFor(() => { pump(); expect(stageOf(newFlow, id)).toBe('done'); }, WAIT);
  return { old, fresh, pump };
};

const protection = (owner: Device) => readProtection({ runtime: owner.runtime, api: owner.api });

describe('a new device shows it is verified right after Yes', () => {
  const flowOf = useVerificationFlows();

  it('shows "verified" before it asks for its keys, and finishes the key transfer in the background', async () => {
    const events: string[] = [];
    const { fresh, pump } = await compareEmoji(flowOf, loggingServer(events), events);

    expect(await protection(fresh)).toBe('finishing');
    expect(events.indexOf('shown done')).toBeGreaterThan(-1);
    expect(events.indexOf('shown done')).toBeLessThan(events.indexOf('m.secret.request'));
    await vi.waitFor(async () => { pump(); expect(await protection(fresh)).toBe('on'); }, WAIT);
  }, 60_000);

  it('finishes the transfer after the tab closes in the middle and opens again', async () => {
    const events: string[] = [];
    const server = loggingServer(events);
    const { old, fresh } = await compareEmoji(flowOf, server, events);
    expect(await protection(fresh)).toBe('finishing');
    await fresh.runtime.stop();

    const runtime = createCryptoRuntime({
      api: serverApi(server, userId, otherSession), storeKeys: memoryStoreKeys(), lock: fakeLocks().lock,
      openEngine: memoryEngines(fresh.engines.disk).open, ...timers(),
    });
    runtimes.push(runtime);
    runtime.start(otherSession);
    await vi.waitFor(() => expect(runtime.getState().status).toBe('ready'));
    const reopened = { ...fresh, runtime };
    flowOf(reopened);

    expect(await protection(reopened)).toBe('finishing');
    await vi.waitFor(async () => {
      [old.runtime, runtime].forEach((owner) => owner.requestSync());
      expect(await protection(reopened)).toBe('on');
    }, WAIT);
  }, 60_000);
});
