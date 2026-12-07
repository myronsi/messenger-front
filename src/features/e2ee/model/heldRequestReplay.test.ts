import { DeviceId, DeviceLists, initAsync, KeysUploadRequest, OlmMachine, UserId } from '@matrix-org/matrix-sdk-crypto-wasm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createVerifications } from './verification';

const synced = { signed_curve25519: 50 };

const uploadOneTimeKeys = async (machine: OlmMachine) => {
  const [upload] = (await machine.outgoingRequests()).filter((request) => request instanceof KeysUploadRequest);
  if (!upload) return 0;
  await machine.markRequestAsSent(upload.id, upload.type, JSON.stringify({ one_time_key_counts: synced }));
  return Object.keys((JSON.parse(upload.body) as { one_time_keys?: object }).one_time_keys ?? {}).length;
};

describe('replaying held verification requests', () => {
  beforeAll(async () => {
    await initAsync();
  });

  it('shows why a replay needs the synced key counts: an empty count makes the SDK upload 50 more one-time keys', async () => {
    const machine = await OlmMachine.initialize(new UserId('@anna:messenger'), new DeviceId('ANNA'));
    await uploadOneTimeKeys(machine);
    const counts = new Map(Object.entries(synced));
    const fallback = new Set(['signed_curve25519']);

    await machine.receiveSyncChanges('[]', new DeviceLists(), counts, fallback);
    expect(await uploadOneTimeKeys(machine)).toBe(0);
    await machine.receiveSyncChanges('[]', new DeviceLists(), counts, fallback);
    expect(await uploadOneTimeKeys(machine)).toBe(0);
    await machine.receiveSyncChanges('[]', new DeviceLists(), new Map(), fallback);
    expect(await uploadOneTimeKeys(machine)).toBe(50);
    machine.close();
  });

  it('replays a request from a device that became known with the key counts of the last sync', async () => {
    const request = { type: 'm.key.verification.request', sender: '@anna:messenger', content: { from_device: 'NEW', timestamp: Date.now() } };
    let known = false;
    const receiveSyncChanges = vi.fn(async () => []);
    const machine = { getDevice: async () => (known ? { free: () => undefined } : undefined), receiveSyncChanges } as unknown as OlmMachine;
    const flows = createVerifications(machine);
    const counts = new Map(Object.entries(synced));
    const fallback = new Set(['signed_curve25519']);

    expect(await flows.screenToDevice([request])).toEqual([]);
    flows.noteKeyCounts(counts, fallback);
    known = true;
    await flows.replayHeldRequests();

    expect(receiveSyncChanges).toHaveBeenCalledWith(JSON.stringify([request]), expect.any(DeviceLists), counts, fallback);
  });
});
