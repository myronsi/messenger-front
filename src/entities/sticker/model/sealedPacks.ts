import { useEffect, useSyncExternalStore } from 'react';
import { apiClient } from '@/shared/api/client';
import { contractData } from '@/shared/api/tasks';
import type { StickerPack } from './types';

export interface SealedPackRef {
  packId: string;
  slug: string | null;
}

export type PackEntry = { status: 'loading' } | { status: 'ready'; pack: StickerPack; at: number } | { status: 'failed'; at: number };

const KEEP_MS = 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const entries = new Map<string, PackEntry>();
const listeners = new Set<() => void>();

const keyOf = ({ packId, slug }: SealedPackRef) => `${packId}:${slug ?? ''}`;
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

const load = async (ref: SealedPackRef, newerThan: number) => {
  const key = keyOf(ref);
  entries.set(key, { status: 'loading' });
  notify();
  try {
    const pack = contractData(await apiClient.GET('/stickers/packs/{pack_id}', {
      params: { path: { pack_id: ref.packId }, ...(ref.slug ? { query: { slug: ref.slug } } : {}) },
    }));
    entries.set(key, { status: 'ready', pack, at: Math.max(Date.now(), newerThan) });
  } catch {
    entries.set(key, { status: 'failed', at: Math.max(Date.now(), newerThan) });
  }
  notify();
};

const fresh = (entry: PackEntry | undefined, newerThan: number) => {
  if (!entry || entry.status === 'loading') return !!entry;
  const age = Date.now() - entry.at;
  return age < (entry.status === 'ready' ? KEEP_MS : RETRY_MS) && entry.at >= newerThan;
};

export const forgetSealedStickerPacks = () => {
  entries.clear();
  notify();
};

const holds = (entry: PackEntry | undefined, stickerId: string | null) => (
  entry?.status === 'ready' && entry.pack.stickers.some((sticker) => String(sticker.id) === stickerId)
);

export const useSealedStickerPack = (ref: SealedPackRef | null, stickerId: string | null, sentAt: number) => {
  const key = ref ? keyOf(ref) : null;
  const entry = useSyncExternalStore(subscribe, () => (key ? entries.get(key) : undefined));
  const packId = ref?.packId;
  const slug = ref?.slug ?? null;
  const newerThan = entry?.status === 'ready' && !holds(entry, stickerId) && Number.isFinite(sentAt) ? sentAt : 0;
  useEffect(() => {
    if (!packId) return;
    const wanted = { packId, slug };
    if (!fresh(entries.get(keyOf(wanted)), newerThan)) void load(wanted, newerThan);
  }, [packId, slug, newerThan]);
  return entry;
};
