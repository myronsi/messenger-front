import { expect, it, vi } from 'vitest';
import { trackGroupMembers } from './groupKeys';
import { createHistorySharing, type GroupFacts, type HistorySharingApi } from './historySharing';

vi.mock('./groupKeys', () => ({ trackGroupMembers: vi.fn(async () => undefined) }));

const facts = (memberIds: string[], encrypted = true): GroupFacts => ({
  encrypted, historyForLinkJoins: false, memberIds, managerIds: ['owner'], myHistoryPending: false,
});

it('asks for the keys of every member of every encrypted group in one call when the runtime gets ready (L98)', async () => {
  const order: string[] = [];
  const groups: Record<string, GroupFacts> = { g1: facts(['anna', 'ben']), g2: facts(['anna', 'cara']), g3: facts(['dan'], false) };
  vi.mocked(trackGroupMembers).mockImplementation(async (_runtime, _send, ids) => { order.push(`track ${ids.join(',')}`); });
  const api = {
    encryptedGroups: async () => Object.keys(groups),
    group: async (chatId: string) => groups[chatId],
    joinLines: async (chatId: string) => { order.push(`lines ${chatId}`); return []; },
    historyRequests: async () => [],
  } as unknown as HistorySharingApi;
  const runtime = {} as never;
  const send = vi.fn();
  const service = createHistorySharing({ runtime, send, api, marks: new Set<string>(), ownId: () => 'anna', now: () => Date.now() });

  await service.catchUp();

  expect(order).toEqual(['track anna,ben,cara', 'lines g1', 'lines g2']);
  expect(trackGroupMembers).toHaveBeenCalledWith(runtime, send, ['anna', 'ben', 'cara']);
});
