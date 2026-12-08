import { initAsync, Sas, VerificationRequestPhase } from '@matrix-org/matrix-sdk-crypto-wasm';
import type { OlmMachine } from '@matrix-org/matrix-sdk-crypto-wasm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createVerifications } from './verification';

const contactRequest = (phase: VerificationRequestPhase, accept: () => unknown) => ({
  otherUserId: { toString: () => '@ben:messenger' },
  flowId: 'flow',
  weStarted: () => false,
  isSelfVerification: () => false,
  isCancelled: () => false,
  isDone: () => false,
  phase: () => phase,
  getVerification: () => Object.assign(Object.create(Sas.prototype) as Sas, { hasBeenAccepted: () => false, isCancelled: () => false, accept }),
});

const machineWith = (request: ReturnType<typeof contactRequest>) => ({
  userId: { toString: () => '@anna:messenger' },
  deviceId: { toString: () => 'ANNA' },
  getVerificationRequests: () => [request],
  getDevice: async () => undefined,
}) as unknown as OlmMachine;

describe('advancing verifications', () => {
  beforeAll(async () => {
    await initAsync();
  });

  it('ignores emoji a contact started before the request was accepted', async () => {
    const accept = vi.fn();
    expect(await createVerifications(machineWith(contactRequest(VerificationRequestPhase.Requested, accept))).advanceVerifications()).toEqual([]);
    expect(accept).not.toHaveBeenCalled();
  });

  it('accepts the emoji once the request was accepted', async () => {
    const accept = vi.fn(() => undefined);
    await createVerifications(machineWith(contactRequest(VerificationRequestPhase.Transitioned, accept))).advanceVerifications();
    expect(accept).toHaveBeenCalledOnce();
  });
});
