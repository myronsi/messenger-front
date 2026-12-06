import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, expect, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { protectHistory } from '../model/setup';
import { createVerificationFlow, type VerificationFlow } from '../model/verificationFlow';
import { FakeKeyServer } from './fakeKeyServer';
import { device, otherSession, runtimes, sessionId, userId } from './setupDevice';

type Device = Awaited<ReturnType<typeof device>>;

export const WAIT = { timeout: 15_000, interval: 50 };

export const protectedDevice = async (server: FakeKeyServer, deviceId = sessionId, owner = userId) => {
  const created = await device(server, deviceId, owner);
  const recoveryKey = createRecoveryKey();
  await protectHistory({ runtime: created.runtime, api: created.api, reauth: async () => { server.reauth(deviceId); } }, recoveryKey);
  return { ...created, recoveryKey };
};

export const stageOf = (flow: VerificationFlow, id: string) => flow.current().find((view) => view.id === id)?.stage;

export const viewIn = (flow: VerificationFlow, id: string) => flow.current().find((view) => view.id === id);

export const useVerificationFlows = () => {
  const stops: (() => void)[] = [];
  beforeAll(async () => {
    await initAsync();
  });
  afterEach(async () => {
    stops.splice(0).forEach((stop) => stop());
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });
  return (owner: Device) => {
    const flow = createVerificationFlow(owner.runtime, owner.api);
    stops.push(flow.start());
    return flow;
  };
};

type FlowOf = ReturnType<typeof useVerificationFlows>;

export const ownDevices = async (flowOf: FlowOf) => {
  const server = new FakeKeyServer();
  const old = await protectedDevice(server);
  const fresh = await device(server, otherSession, userId);
  const oldFlow = flowOf(old);
  const newFlow = flowOf(fresh);
  const pump = () => [old, fresh].forEach((owner) => owner.runtime.requestSync());
  return { server, old, fresh, oldFlow, newFlow, pump };
};

const localOf = (matrixId: string) => matrixId.slice(1, matrixId.indexOf(':'));

export const verifyContact = async (flowOf: FlowOf, verifier: Device, contact: Device, contactId: string, verifierId: string) => {
  const verifierFlow = flowOf(verifier);
  const contactFlow = flowOf(contact);
  const pump = () => [verifier, contact].forEach((owner) => owner.runtime.requestSync());
  await contactFlow.contactTrust(localOf(verifierId));
  const [id] = await verifierFlow.verifyUser(localOf(contactId));
  await vi.waitFor(() => {
    pump();
    expect(contactFlow.current().some((view) => !view.weStarted && view.stage === 'requested')).toBe(true);
  }, WAIT);
  const answerId = contactFlow.current().find((view) => !view.weStarted)?.id ?? '';
  await contactFlow.accept(answerId);
  await vi.waitFor(() => {
    pump();
    expect([stageOf(verifierFlow, id), stageOf(contactFlow, answerId)]).toEqual(['emoji', 'emoji']);
  }, WAIT);
  await verifierFlow.confirm(id);
  await contactFlow.confirm(answerId);
  await vi.waitFor(async () => {
    pump();
    expect(await verifierFlow.contactTrust(localOf(contactId))).toBe('verified');
  }, WAIT);
  return verifierFlow;
};
