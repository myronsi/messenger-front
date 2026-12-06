import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, otherSession, runtimes } from '../test/setupDevice';
import { protectHistory } from './setup';
import { createVerificationFlow } from './verificationFlow';

const protectedAccount = async () => {
  const server = new FakeKeyServer();
  const first = await device(server, otherSession);
  await protectHistory({ runtime: first.runtime, api: first.api, reauth: async () => { server.reauth(otherSession); } }, createRecoveryKey());
  return { server, first };
};

const flowOf = ({ runtime, api }: Awaited<ReturnType<typeof device>>) => createVerificationFlow(runtime, api);

describe('asking the own devices after a password sign-in', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  it('sends the own-device request when another device holds the keys', async () => {
    const { server } = await protectedAccount();
    const second = await device(server);
    const flow = flowOf(second);

    await expect(flow.askOwnDevices()).resolves.toBe(true);

    await flow.refresh();
    expect(flow.current()).toEqual([expect.objectContaining({ own: true, weStarted: true, stage: 'requested' })]);
  });

  it('sends nothing when the only other device has not set up encryption', async () => {
    const { server, first } = await protectedAccount();
    await device(server);
    const flow = flowOf(first);

    await expect(flow.askOwnDevices()).resolves.toBe(false);

    await flow.refresh();
    expect(flow.current()).toEqual([]);
  });
});
