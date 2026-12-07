import { useEffect, useState } from 'react';
import { sessionScope } from '@/shared/api/indexedStore';
import { getOfflineDb } from '@/shared/offline';
import type { Sticker } from './types';

export const SEALED_RECENT_KEY = 'sealed-recent-stickers';
const RECENT_LIMIT = 20;
const memory = new Map<string, Sticker[]>();
const listeners = new Set<(stickers: Sticker[]) => void>();
let pending: Promise<unknown> = Promise.resolve();

const memoryKey = () => sessionScope() ?? '';
const openDb = () => getOfflineDb().catch(() => null);

export const mergeRecentStickers = (first: readonly Sticker[], second: readonly Sticker[]) => {
  const seen = new Set<string>();
  return [...first, ...second].filter((sticker) => {
    const id = String(sticker.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }).slice(0, RECENT_LIMIT);
};

const loadSealedRecent = async (): Promise<Sticker[]> => {
  const db = await openDb();
  if (!db) return memory.get(memoryKey()) ?? [];
  return (await db.getSealed<Sticker[]>(SEALED_RECENT_KEY).catch(() => undefined)) ?? [];
};

const saveSealedRecent = async (stickers: Sticker[]) => {
  const db = await openDb();
  if (!db) {
    memory.set(memoryKey(), stickers);
    return;
  }
  await db.setSealed(SEALED_RECENT_KEY, stickers).catch(() => undefined);
};

export const rememberSealedSticker = (sticker: Sticker) => {
  const next = pending.then(async () => {
    const stickers = mergeRecentStickers([sticker], await loadSealedRecent());
    await saveSealedRecent(stickers);
    listeners.forEach((listener) => listener(stickers));
  });
  pending = next.catch(() => undefined);
  return next;
};

export const useSealedRecentStickers = () => {
  const [stickers, setStickers] = useState<Sticker[]>([]);
  useEffect(() => {
    let active = true;
    void loadSealedRecent().then((stored) => {
      if (active) setStickers(stored);
    });
    listeners.add(setStickers);
    return () => {
      active = false;
      listeners.delete(setStickers);
    };
  }, []);
  return stickers;
};
