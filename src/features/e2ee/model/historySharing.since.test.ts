import { describe, expect, it, vi } from 'vitest';
import { PENDING_MS } from './historyBundles';
import { createHistorySharing, type HistorySharingApi } from './historySharing';

describe('catching up on joins after being offline', () => {
  it('asks for the join lines of the whole pending week, not only the newest page (L130)', async () => {
    const joinLines = vi.fn(async () => []);
    const api = {
      encryptedGroups: async () => ['7'],
      group: async () => ({ encrypted: true, historyForLinkJoins: false, memberIds: [], managerIds: [], myHistoryPending: false }),
      joinLines,
    } as unknown as HistorySharingApi;
    const now = Date.parse('2026-12-07T12:00:00Z');
    const service = createHistorySharing({
      runtime: { use: vi.fn() }, send: vi.fn(), api, marks: new Set(), ownId: () => 'anna', now: () => now,
    });

    await service.catchUp();

    expect(joinLines).toHaveBeenCalledWith('7', now - PENDING_MS);
  });
});
