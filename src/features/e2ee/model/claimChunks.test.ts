import { describe, expect, it, vi } from 'vitest';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { sessionId, userId } from '../test/setupDevice';
import { protectedDevice, useVerificationFlows, WAIT } from '../test/verificationHarness';
import { claimedDevices } from './claimChunks';
import type { CryptoEngine } from './engine';
import { decryptEnvelopes, encryptText } from './encryptedChats';
import type { KeyCall } from './keyRequests';
import { sendInChunks, sendKeyRequests } from './sendKeyRequests';

const claimFor = (users: number, devicesEach: number) => JSON.stringify({
  timeout: 10_000,
  one_time_keys: Object.fromEntries(Array.from({ length: users }, (_, user) => [
    `@${user}:messenger`, Object.fromEntries(Array.from({ length: devicesEach }, (_, device) => [`D${device}`, 'signed_curve25519'])),
  ])),
});

const answerEach = vi.fn(async (call: KeyCall) => {
  const { one_time_keys: wanted } = JSON.parse(call.body) as { one_time_keys: Record<string, Record<string, string>> };
  if (claimedDevices(call.body) > 1_000) throw Object.assign(new Error('too many keys'), { status: 400 });
  return JSON.stringify({
    one_time_keys: Object.fromEntries(Object.entries(wanted).map(([user, devices]) => [user, Object.fromEntries(Object.keys(devices).map((device) => [device, { key: `${user}/${device}` }]))])),
    failures: {},
  });
});

describe('claiming one-time keys for a group of 1,000', () => {
  useVerificationFlows();

  it('sends 1,500 devices as two claims of at most 1,000 and hands the engine one merged answer', async () => {
    answerEach.mockClear();
    const markSent = vi.fn(async () => undefined);
    const engine = { markSent } as unknown as CryptoEngine;

    await sendKeyRequests(engine, answerEach, [{ id: 'r1', type: 1, call: { kind: 'keys-claim', body: claimFor(750, 2) } }]);

    expect(answerEach).toHaveBeenCalledTimes(2);
    expect(answerEach.mock.calls.map(([call]) => claimedDevices(call.body))).toEqual([1_000, 500]);
    expect(JSON.parse(answerEach.mock.calls[1][0].body)).toMatchObject({ timeout: 10_000 });
    expect(markSent).toHaveBeenCalledTimes(1);
    const [, , merged] = markSent.mock.calls[0] as unknown as [string, number, string];
    const keys = (JSON.parse(merged) as { one_time_keys: Record<string, Record<string, unknown>> }).one_time_keys;
    expect(Object.keys(keys)).toHaveLength(750);
    expect(keys['@749:messenger']).toEqual({ D0: { key: '@749:messenger/D0' }, D1: { key: '@749:messenger/D1' } });
  });

  it('sends a claim of 1,000 devices or fewer as it is', async () => {
    answerEach.mockClear();
    const body = claimFor(500, 2);

    await sendInChunks(answerEach, { kind: 'keys-claim', body });

    expect(answerEach).toHaveBeenCalledTimes(1);
    expect(answerEach).toHaveBeenCalledWith({ kind: 'keys-claim', body });
  });

  it('lets a real device encrypt for two people whose one-time keys came back in separate claims', async () => {
    const server = new FakeKeyServer();
    const anna = await protectedDevice(server, sessionId, userId);
    const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
    const caraId = '@2d8f6b4a-9c1e-4a7d-b3f5-6e8a0c2d4f61:messenger';
    const ben = await protectedDevice(server, 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21', benId);
    const cara = await protectedDevice(server, 'e7a1c3f5-4b2d-4e6a-9c8f-1d3b5a7e9c42', caraId);
    const claims: number[] = [];
    const oneByOne = (call: KeyCall) => {
      if (call.kind === 'keys-claim') claims.push(claimedDevices(call.body));
      return call.kind === 'keys-claim' && claimedDevices(call.body) > 1 ? sendInChunks(oneByOne, call, 1) : anna.api.send(call);
    };
    const local = (id: string) => id.slice(1, id.indexOf(':'));
    const chatId = '7300000000000000009';

    const { envelope } = await encryptText(anna.runtime, oneByOne, chatId, [local(benId), local(caraId)], { body: 'claimed in two parts' });

    expect(claims).toEqual([2, 1, 1]);
    for (const reader of [ben, cara]) {
      await vi.waitFor(async () => {
        reader.runtime.requestSync();
        const [result] = await decryptEnvelopes(reader.runtime, reader.api.send, [{ chatId, senderId: local(userId), messageId: 'm1', sentAt: '2026-12-06T10:00:00Z', envelope }]);
        expect(result).toMatchObject({ kind: 'text', text: 'claimed in two parts' });
      }, WAIT);
    }
  }, 120_000);
});
