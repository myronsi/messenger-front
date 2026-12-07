import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sticker } from './types';
import { mergeRecentStickers, rememberSealedSticker, SEALED_RECENT_KEY } from './sealedRecent';

const sealed = vi.hoisted(() => new Map<string, unknown>());
const plainStore = vi.hoisted(() => vi.fn());
vi.mock('@/shared/offline', () => ({
  getOfflineDb: async () => ({
    getSealed: async (name: string) => sealed.get(name),
    setSealed: async (name: string, value: unknown) => { sealed.set(name, value); },
  }),
}));
vi.mock('@/shared/api/offlineStore', () => ({ storeValue: plainStore, readStored: plainStore }));

const sticker = (id: string) => ({ id, pack_id: '3', emoji: '🐱', is_animated: false, image: { url: `/s/${id}` } }) as Sticker;

describe('recent stickers', () => {
  beforeEach(() => sealed.clear());

  it('keeps the first list first, drops repeats and stops at 20', () => {
    const many = Array.from({ length: 30 }, (_, index) => sticker(String(index + 10)));

    expect(mergeRecentStickers([sticker('1'), sticker('2')], [sticker('2'), sticker('3')]).map((item) => item.id)).toEqual(['1', '2', '3']);
    expect(mergeRecentStickers([sticker('1')], many)).toHaveLength(20);
  });

  it('keeps stickers sent in encrypted chats only in the encrypted store on this device, newest first', async () => {
    await Promise.all([rememberSealedSticker(sticker('1')), rememberSealedSticker(sticker('2'))]);
    await rememberSealedSticker(sticker('1'));

    expect((sealed.get(SEALED_RECENT_KEY) as Sticker[]).map((item) => item.id)).toEqual(['1', '2']);
    expect(plainStore).not.toHaveBeenCalled();
  });
});
