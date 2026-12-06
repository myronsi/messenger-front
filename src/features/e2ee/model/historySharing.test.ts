import { describe, expect, it, vi } from 'vitest';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { sessionId, userId } from '../test/setupDevice';
import { protectedDevice, useVerificationFlows, WAIT } from '../test/verificationHarness';
import { decryptEnvelopes, encryptText, type Envelope } from './encryptedChats';
import { trackGroupMembers } from './groupKeys';
import type { DownloadBundle, UploadBundle } from './historyBundles';
import { createHistorySharing, type GroupFacts, type HistorySharingApi, type JoinLine } from './historySharing';

const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const caraId = '@2d8f6b4a-9c1e-4a7d-b3f5-6e8a0c2d4f61:messenger';
const localOf = (matrixId: string) => matrixId.slice(1, matrixId.indexOf(':'));
const anna = localOf(userId);
const ben = localOf(benId);
const cara = localOf(caraId);
const chatId = '7300000000000000003';

type Device = Awaited<ReturnType<typeof protectedDevice>>;

const fakeGroupApi = (facts: GroupFacts, lines: JoinLine[] = []) => {
  const stored = new Map<string, Uint8Array>();
  const requests = new Set<string>();
  const conflicts: string[] = [];
  const upload = vi.fn<UploadBundle>(async (data, target) => {
    const url = `/attachments/${stored.size + 1}/content?for=${target.recipientId}`;
    stored.set(url, new Uint8Array(data));
    return url;
  });
  const download = vi.fn<DownloadBundle>(async (url) => new Uint8Array(stored.get(url) ?? []));
  const api: HistorySharingApi = {
    encryptedGroups: async () => [chatId],
    joinLines: async () => lines,
    group: async () => ({ ...facts, memberIds: [...facts.memberIds], managerIds: [...facts.managerIds] }),
    historyRequests: async () => [...requests],
    requestDone: async (_, userId) => {
      if (!requests.delete(userId)) conflicts.push(userId);
      facts.myHistoryPending = false;
    },
    upload,
    download,
  };
  return { api, facts, lines, requests, conflicts, upload };
};

const serviceFor = (device: Device, api: HistorySharingApi, me: string) => {
  const marks = new Set<string>();
  return createHistorySharing({
    runtime: device.runtime, send: device.api.send, api, marks, ownId: () => me, now: () => Date.now(),
  });
};

const read = (reader: Device, senderId: string, envelope: Envelope) => decryptEnvelopes(reader.runtime, reader.api.send, [{
  chatId, senderId, messageId: 'm1', sentAt: '2026-12-06T10:00:00Z', envelope,
}]).then(([result]) => result);

const readsSoon = async (reader: Device, service: ReturnType<typeof serviceFor>, envelope: Envelope) => {
  await vi.waitFor(async () => {
    reader.runtime.requestSync();
    await service.receive();
    await expect(read(reader, anna, envelope)).resolves.toMatchObject({ kind: 'text', text: 'before the join' });
  }, WAIT);
};

const devices = async () => {
  const server = new FakeKeyServer();
  const annaDevice = await protectedDevice(server, sessionId, userId);
  const benDevice = await protectedDevice(server, 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21', benId);
  const caraDevice = await protectedDevice(server, 'e7a1c3f5-4b2d-4e6a-9c8f-1d3b5a7e9c42', caraId);
  await trackGroupMembers(annaDevice.runtime, annaDevice.api.send, [ben]);
  const { envelope } = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: 'before the join' });
  return { annaDevice, benDevice, caraDevice, envelope };
};

const facts = (extra: Partial<GroupFacts> = {}): GroupFacts => ({
  encrypted: true, historyForLinkJoins: false, memberIds: [anna, ben, cara], managerIds: [anna], myHistoryPending: false, ...extra,
});

const joinLine = (kind: JoinLine['kind'], messageId: string, byLink = false): JoinLine => ({
  chatId, messageId, kind, byLink, memberId: cara, invitedBy: anna, at: Date.now(),
});

describe('sharing history with new members (F10)', () => {
  useVerificationFlows();

  it('shares once with a member Anna added, also when Anna was offline at the join and shares at her next start', async () => {
    const { annaDevice, caraDevice, envelope } = await devices();
    const added = joinLine('member_added', 'j1');
    const group = fakeGroupApi(facts(), [added]);
    const annaService = serviceFor(annaDevice, group.api, anna);
    const caraService = serviceFor(caraDevice, group.api, cara);

    await caraService.handleLine(added);
    expect(caraService.waitingForJoin(chatId)).toBe(true);
    expect(group.upload).not.toHaveBeenCalled();

    await annaService.catchUp();
    await annaService.catchUp();
    await annaService.handleLine(added);
    expect(group.upload).toHaveBeenCalledTimes(1);

    await readsSoon(caraDevice, caraService, envelope);
    expect(caraService.waitingForJoin(chatId)).toBe(false);
  }, 120_000);

  it('gives a link joiner the link creator\'s bundle only while "New members by link see earlier messages" is on', async () => {
    const { annaDevice, caraDevice, envelope } = await devices();
    const group = fakeGroupApi(facts());
    const annaService = serviceFor(annaDevice, group.api, anna);
    const caraService = serviceFor(caraDevice, group.api, cara);

    await annaService.handleLine(joinLine('member_joined', 'j1', true));
    expect(group.upload).not.toHaveBeenCalled();
    expect(await read(caraDevice, anna, envelope)).toMatchObject({ kind: 'waiting' });

    group.facts.historyForLinkJoins = true;
    await caraService.handleLine(joinLine('member_joined', 'j2', true));
    await annaService.handleLine(joinLine('member_joined', 'j2', true));
    expect(group.upload).toHaveBeenCalledTimes(1);
    await readsSoon(caraDevice, caraService, envelope);
  }, 120_000);

  it('shares with a member who accepted Anna\'s invitation while the link setting is off', async () => {
    const { annaDevice, caraDevice, envelope } = await devices();
    const group = fakeGroupApi(facts());
    const annaService = serviceFor(annaDevice, group.api, anna);
    const caraService = serviceFor(caraDevice, group.api, cara);

    await caraService.handleLine(joinLine('member_joined', 'j1'));
    await annaService.handleLine(joinLine('member_joined', 'j1'));

    expect(group.upload).toHaveBeenCalledTimes(1);
    await readsSoon(caraDevice, caraService, envelope);
  }, 120_000);

  it('shares nothing when the joiner left again, the sharer left, or the group was switched off', async () => {
    const { annaDevice } = await devices();
    const group = fakeGroupApi(facts({ memberIds: [anna, ben] }));
    const annaService = serviceFor(annaDevice, group.api, anna);

    await annaService.handleLine(joinLine('member_added', 'j1'));
    group.facts.memberIds = [ben, cara];
    await annaService.handleLine(joinLine('member_added', 'j2'));
    group.facts.memberIds = [anna, ben, cara];
    group.facts.encrypted = false;
    await annaService.handleLine(joinLine('member_added', 'j3'));

    expect(group.upload).not.toHaveBeenCalled();
  }, 120_000);

  it('answers a history request after a switch: the first admin shares, a later admin finds it done, a racing one gets 409 and stops', async () => {
    const { annaDevice, benDevice, caraDevice, envelope } = await devices();
    const group = fakeGroupApi(facts({ managerIds: [anna, ben], myHistoryPending: true }));
    group.requests.add(cara);
    const annaService = serviceFor(annaDevice, group.api, anna);
    const caraService = serviceFor(caraDevice, group.api, cara);
    await caraService.catchUp();
    expect(caraService.historyRequested(chatId)).toBe(true);

    await vi.waitFor(async () => {
      benDevice.runtime.requestSync();
      await expect(read(benDevice, anna, envelope)).resolves.toMatchObject({ kind: 'text' });
    }, WAIT);

    await annaService.answerRequests(chatId, [cara]);
    expect(group.upload).toHaveBeenCalledTimes(1);
    expect(group.requests.size).toBe(0);

    await serviceFor(benDevice, group.api, ben).answerRequests(chatId, [cara]);
    expect(group.upload).toHaveBeenCalledTimes(1);

    const racingBen = serviceFor(benDevice, { ...group.api, historyRequests: async () => [cara] }, ben);
    await expect(racingBen.answerRequests(chatId, [cara])).resolves.toBeUndefined();
    expect(group.conflicts).toEqual([cara]);
    await serviceFor(benDevice, group.api, ben).catchUp();
    expect(group.upload).toHaveBeenCalledTimes(2);

    await readsSoon(caraDevice, caraService, envelope);
    expect(caraService.historyRequested(chatId)).toBe(false);
    expect(caraService.historyReceived(chatId)).toBe(true);
  }, 120_000);
});
