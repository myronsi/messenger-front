import { expect, it, vi } from 'vitest';
import { PENDING_MS } from './historyBundles';
import { createHistorySharing, type HistorySharingApi, type JoinLine } from './historySharing';

it('shares nothing for a join line older than the pending window, for example on a new device of the inviter', async () => {
  const group = vi.fn(async () => ({ encrypted: true, historyForLinkJoins: false, memberIds: ['anna', 'cara'], managerIds: ['anna'], myHistoryPending: false }));
  const upload = vi.fn();
  const api = { group, upload } as unknown as HistorySharingApi;
  const now = Date.parse('2026-12-08T10:00:00Z');
  const service = createHistorySharing({
    runtime: {} as never, send: vi.fn(), api, marks: new Set<string>(), ownId: () => 'anna', now: () => now,
  });
  const line: JoinLine = { chatId: 'c1', messageId: 'j1', kind: 'member_added', byLink: false, memberId: 'cara', invitedBy: 'anna', at: now - PENDING_MS - 1 };

  await service.handleLine(line);

  expect(group).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
});
