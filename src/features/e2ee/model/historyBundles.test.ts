import { describe, expect, it, vi } from 'vitest';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { sessionId, userId } from '../test/setupDevice';
import { protectedDevice, useVerificationFlows, WAIT } from '../test/verificationHarness';
import { decryptEnvelopes, encryptText, type Envelope } from './encryptedChats';
import { trackGroupMembers } from './groupKeys';
import {
  awaitHistory, bundleHashMatches, pendingHistory, PENDING_MS, receiveHistory, shareHistory, type DownloadBundle, type UploadBundle,
} from './historyBundles';

const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const caraId = '@2d8f6b4a-9c1e-4a7d-b3f5-6e8a0c2d4f61:messenger';
const benSession = 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21';
const caraSession = 'e7a1c3f5-4b2d-4e6a-9c8f-1d3b5a7e9c42';
const localOf = (matrixId: string) => matrixId.slice(1, matrixId.indexOf(':'));
const anna = localOf(userId);
const ben = localOf(benId);
const cara = localOf(caraId);
const chatId = '7300000000000000002';

type Device = Awaited<ReturnType<typeof protectedDevice>>;

const blobs = () => {
  const stored = new Map<string, Uint8Array>();
  const upload = vi.fn<UploadBundle>(async (data, target) => {
    const url = `/attachments/${stored.size + 1}/content?for=${target.recipientId}`;
    stored.set(url, new Uint8Array(data));
    return url;
  });
  const download = vi.fn<DownloadBundle>(async (url) => {
    const data = stored.get(url);
    if (!data) throw new Error('not found');
    return new Uint8Array(data);
  });
  return { stored, upload, download };
};

const read = (reader: Device, senderId: string, messageId: string, envelope: Envelope) => decryptEnvelopes(reader.runtime, reader.api.send, [{
  chatId, senderId, messageId, sentAt: '2026-12-06T10:00:00Z', envelope,
}]).then(([result]) => result);

const receivedSoon = async (reader: Device, download: DownloadBundle, senders: string[]) => {
  await vi.waitFor(async () => {
    reader.runtime.requestSync();
    await expect(receiveHistory(reader.runtime, reader.api.send, download, chatId, senders)).resolves.toBe('imported');
  }, WAIT);
};

const group = async () => {
  const server = new FakeKeyServer();
  const annaDevice = await protectedDevice(server, sessionId, userId);
  const benDevice = await protectedDevice(server, benSession, benId);
  const caraDevice = await protectedDevice(server, caraSession, caraId);
  await trackGroupMembers(annaDevice.runtime, annaDevice.api.send, [ben]);
  const before = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: 'before Cara joined' });
  const fromBen = await encryptText(benDevice.runtime, benDevice.api.send, chatId, [anna], { body: 'Ben before Cara joined' });
  await vi.waitFor(async () => {
    annaDevice.runtime.requestSync();
    await expect(read(annaDevice, ben, 'm2', fromBen.envelope)).resolves.toMatchObject({ kind: 'text' });
  }, WAIT);
  return { server, annaDevice, benDevice, caraDevice, before, fromBen };
};

describe('history bundles for new members (F10)', () => {
  useVerificationFlows();

  it('lets a member invited by Anna read what Anna could read before the join', async () => {
    const { annaDevice, caraDevice, before, fromBen } = await group();
    const { upload, download } = blobs();
    expect(await read(caraDevice, anna, 'm1', before.envelope)).toMatchObject({ kind: 'waiting' });

    await awaitHistory(caraDevice.runtime, chatId, anna);
    expect(await pendingHistory(caraDevice.runtime, Date.now())).toEqual([expect.objectContaining({ chatId, inviterId: anna })]);
    await expect(shareHistory(annaDevice.runtime, annaDevice.api.send, upload, { chatId, recipientId: cara })).resolves.toEqual({ kind: 'shared' });
    expect(upload).toHaveBeenCalledWith(expect.any(Uint8Array), expect.objectContaining({ chatId, recipientId: cara }));

    await receivedSoon(caraDevice, download, [anna]);

    await expect(read(caraDevice, anna, 'm1', before.envelope)).resolves.toMatchObject({ kind: 'text', text: 'before Cara joined' });
    await expect(read(caraDevice, ben, 'm2', fromBen.envelope)).resolves.toMatchObject({ kind: 'text', text: 'Ben before Cara joined' });
    expect(await pendingHistory(caraDevice.runtime, Date.now())).toEqual([]);
  }, 120_000);

  it('imports nothing when the downloaded bundle does not match its hash, and keeps waiting until the 7-day limit', async () => {
    const { annaDevice, caraDevice, before } = await group();
    const { stored, upload, download } = blobs();
    await awaitHistory(caraDevice.runtime, chatId, anna);
    await shareHistory(annaDevice.runtime, annaDevice.api.send, upload, { chatId, recipientId: cara });
    for (const data of stored.values()) data[data.length - 1] ^= 0xff;

    await vi.waitFor(async () => {
      caraDevice.runtime.requestSync();
      await expect(receiveHistory(caraDevice.runtime, caraDevice.api.send, download, chatId, [anna])).resolves.toBe('mismatch');
    }, WAIT);

    expect(await read(caraDevice, anna, 'm1', before.envelope)).toMatchObject({ kind: 'waiting' });
    expect(await pendingHistory(caraDevice.runtime, Date.now())).toHaveLength(1);
    expect(await pendingHistory(caraDevice.runtime, Date.now() + PENDING_MS + 1)).toEqual([]);
    expect(await pendingHistory(caraDevice.runtime, Date.now())).toEqual([]);
  }, 120_000);

  it('checks the bundle hash against the media encryption info', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const digest = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))).replace(/=+$/, '');

    await expect(bundleHashMatches(bytes, JSON.stringify({ hashes: { sha256: digest } }))).resolves.toBe(true);
    await expect(bundleHashMatches(new Uint8Array([1, 2, 4]), JSON.stringify({ hashes: { sha256: digest } }))).resolves.toBe(false);
    await expect(bundleHashMatches(bytes, '{}')).resolves.toBe(false);
  });
});
