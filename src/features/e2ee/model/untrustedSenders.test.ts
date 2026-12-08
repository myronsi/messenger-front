import { describe, expect, it, vi } from 'vitest';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, otherSession, sessionId, userId } from '../test/setupDevice';
import { ownDevices, protectedDevice, useVerificationFlows, WAIT } from '../test/verificationHarness';
import { decryptEnvelopes, encryptText, type Envelope } from './encryptedChats';
import { trackGroupMembers } from './groupKeys';
import { awaitHistory, receiveHistory, shareHistory, type DownloadBundle, type UploadBundle } from './historyBundles';
import type { KeyApi } from './keyApi';
import { readProtection } from './setup';

const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const caraId = '@2d8f6b4a-9c1e-4a7d-b3f5-6e8a0c2d4f61:messenger';
const benSession = 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21';
const caraSession = 'e7a1c3f5-4b2d-4e6a-9c8f-1d3b5a7e9c42';
const annaSecondSession = 'd4c2b6a8-3e1f-4a5b-9c7d-0f2e4a6c8b13';
const localOf = (matrixId: string) => matrixId.slice(1, matrixId.indexOf(':'));
const anna = localOf(userId);
const ben = localOf(benId);
const cara = localOf(caraId);
const chatId = '7300000000000000009';

type Device = Awaited<ReturnType<typeof device>>;

const read = (reader: Device, senderId: string, messageId: string, envelope: Envelope) => decryptEnvelopes(reader.runtime, reader.api.send, [{
  chatId, senderId, messageId, sentAt: '2026-12-08T10:00:00Z', envelope,
}]).then(([result]) => result);

const blobs = () => {
  const stored = new Map<string, Uint8Array>();
  const upload = vi.fn<UploadBundle>(async (data) => {
    const url = `/attachments/${stored.size + 1}/content`;
    stored.set(url, new Uint8Array(data));
    return url;
  });
  const download = vi.fn<DownloadBundle>(async (url) => new Uint8Array(stored.get(url) ?? []));
  return { upload, download };
};

const rounds = async (owners: Device[], count = 4) => {
  for (let round = 0; round < count; round += 1) {
    owners.forEach((owner) => owner.runtime.requestSync());
    await Promise.all(owners.map((owner) => owner.runtime.use(async () => undefined)));
  }
};

describe('requests and bundles from devices nobody verified (L153)', () => {
  const flowOf = useVerificationFlows();

  it('the trusted device does not answer a secret request from an own device that is not verified', async () => {
    const { server, old, fresh } = await ownDevices(flowOf);
    for (const name of ['m.cross_signing.master', 'm.megolm_backup.v1']) {
      server.queueToDevice(userId, userId, sessionId, 'm.secret.request', {
        action: 'request', name, request_id: `ask-${name}`, requesting_device_id: otherSession,
      });
    }

    await rounds([old, fresh]);

    expect(server.pending(userId, sessionId)).toBe(0);
    expect(await fresh.runtime.use((engine) => engine.inboxBackupKeys())).toEqual([]);
    expect(await readProtection({ runtime: fresh.runtime, api: fresh.api })).toBe('other-device');
  }, 60_000);

  it('a device its owner never signed cannot encrypt, holds no room keys, and so gives a new member no history bundle', async () => {
    const server = new FakeKeyServer();
    await protectedDevice(server, sessionId, userId);
    const unsigned = await device(server, annaSecondSession, userId);
    const caraDevice = await protectedDevice(server, caraSession, caraId);
    const { upload, download } = blobs();

    await awaitHistory(caraDevice.runtime, chatId, anna);
    await expect(encryptText(unsigned.runtime, unsigned.api.send, chatId, [cara], { body: 'from an unsigned device' })).rejects.toThrow(/not verified/);
    await expect(shareHistory(unsigned.runtime, unsigned.api.send, upload, { chatId, recipientId: cara })).resolves.toEqual({ kind: 'empty' });
    await rounds([unsigned, caraDevice]);

    await expect(receiveHistory(caraDevice.runtime, caraDevice.api.send, download, chatId, [anna])).resolves.toBe('waiting');
    expect(upload).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  }, 120_000);

  it('hands out the room key shares again after a share failed half way, so the retry reaches every member (#351)', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await protectedDevice(server, sessionId, userId);
    await protectedDevice(server, benSession, benId);
    const caraDevice = await protectedDevice(server, caraSession, caraId);
    await trackGroupMembers(annaDevice.runtime, annaDevice.api.send, [ben, cara]);
    let failed = 0;
    const flaky: KeyApi['send'] = async (call) => {
      if (call.kind === 'to-device' && call.eventType === 'm.room.encrypted' && call.body.includes(caraId) && failed === 0) {
        failed += 1;
        throw new Error('network dropped');
      }
      return annaDevice.api.send(call);
    };

    await expect(encryptText(annaDevice.runtime, flaky, chatId, [ben, cara], { body: 'first try' })).rejects.toThrow('network dropped');
    const sealed = await encryptText(annaDevice.runtime, flaky, chatId, [ben, cara], { body: 'second try' });

    expect(failed).toBe(1);
    await vi.waitFor(async () => {
      caraDevice.runtime.requestSync();
      await expect(read(caraDevice, anna, 'm2', sealed.envelope)).resolves.toMatchObject({ kind: 'text', text: 'second try' });
    }, WAIT);
  }, 120_000);
});
