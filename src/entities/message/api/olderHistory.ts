import { useSyncExternalStore } from 'react';
import type { EntityId } from '@/shared/api/entityId';
import { readEnvelope } from '@/shared/lib/encryptedText';
import { capBytes, getOfflineDb, getStorageCap, type OfflineDb } from '@/shared/offline';
import { envelopeOf } from '../model/encryptedMessage';
import type { Message } from '../model/types';
import { fetchHistoryPage } from './historyPage';

export type OlderHistoryStatus = 'idle' | 'running' | 'paused' | 'done' | 'capped' | 'failed';

export interface OlderHistoryState {
  status: OlderHistoryStatus;
  loaded: number;
}

export interface OlderPage {
  history: Message[];
  nextBefore: EntityId | null;
}

export interface OlderHistoryDeps {
  loadPage: (chatId: string, beforeId: string, signal: AbortSignal) => Promise<OlderPage>;
  decrypt: (message: Message) => Promise<unknown>;
  capBytes: () => number | null;
}

interface Progress {
  before: string | null;
  oldest: string | null;
  done: boolean;
  loaded: number;
}

const PAGE = 100;
const CAP_CHECK_PAGES = 10;
const CAP_SHARE = 0.95;
const IDLE: OlderHistoryState = { status: 'idle', loaded: 0 };
const states = new Map<string, OlderHistoryState>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();

const progressKey = (chatId: string) => `older-history:${chatId}`;
const persisted = (message: Message) => !message.upload_status && !message.local_object_url && !message.is_cached;
const loadedOf = (chatId: string) => states.get(chatId)?.loaded ?? 0;

const publish = (chatId: string, state: OlderHistoryState) => {
  states.set(chatId, state);
  listeners.forEach((listener) => listener());
};

export const olderHistoryDeps: OlderHistoryDeps = {
  async loadPage(chatId, beforeId, signal) {
    const result = await fetchHistoryPage({ chatId, beforeId, limit: PAGE }, signal);
    if (!result.data) throw new Error('older history page failed');
    return { history: result.data.history, nextBefore: result.data.has_more_before ? result.data.next_before_id : null };
  },
  async decrypt(message) {
    const read = envelopeOf(message);
    if (read) await readEnvelope(read);
  },
  capBytes: () => capBytes(getStorageCap()),
};

const savedProgress = async (db: OfflineDb, chatId: string) => {
  const saved = await db.getSealed<Progress>(progressKey(chatId));
  const oldest = await db.oldestId(chatId);
  return { saved: saved && saved.oldest === oldest ? saved : null, oldest };
};

const overCap = async (db: OfflineDb, cap: number | null) => cap !== null && (await db.usage()).total >= cap * CAP_SHARE;

const run = async (chatId: string, db: OfflineDb, deps: OlderHistoryDeps, signal: AbortSignal) => {
  const { saved, oldest: first } = await savedProgress(db, chatId);
  let loaded = saved?.loaded ?? 0;
  if (saved?.done) return publish(chatId, { status: 'done', loaded });
  let before = saved ? saved.before : first;
  for (let page = 0; before; page += 1) {
    if (signal.aborted) return publish(chatId, { status: 'paused', loaded });
    publish(chatId, { status: 'running', loaded });
    if (page % CAP_CHECK_PAGES === 0 && await overCap(db, deps.capBytes())) return publish(chatId, { status: 'capped', loaded });
    const { history, nextBefore } = await deps.loadPage(chatId, before, signal);
    const stored = history.filter(persisted);
    await Promise.all(stored.map((message) => deps.decrypt(message).catch(() => undefined)));
    await db.storeMessages(chatId, stored);
    loaded += history.length;
    const oldest = await db.oldestId(chatId);
    before = nextBefore ? String(nextBefore) : null;
    await db.setSealed(progressKey(chatId), { before, oldest, done: !before, loaded } satisfies Progress);
  }
  return publish(chatId, { status: 'done', loaded });
};

export const startOlderHistory = (chatId: EntityId, deps: OlderHistoryDeps = olderHistoryDeps) => {
  const id = String(chatId);
  if (controllers.has(id)) return;
  const controller = new AbortController();
  controllers.set(id, controller);
  publish(id, { status: 'running', loaded: loadedOf(id) });
  void (async () => {
    const db = await getOfflineDb();
    if (!db) throw new Error('no offline database');
    await run(id, db, deps, controller.signal);
  })().catch(() => publish(id, { status: controller.signal.aborted ? 'paused' : 'failed', loaded: loadedOf(id) }))
    .finally(() => { controllers.delete(id); });
};

export const cancelOlderHistory = (chatId: EntityId) => controllers.get(String(chatId))?.abort();

export const loadOlderHistoryState = async (chatId: EntityId) => {
  const id = String(chatId);
  if (controllers.has(id)) return;
  const db = await getOfflineDb();
  if (!db || controllers.has(id)) return;
  const { saved } = await savedProgress(db, id);
  publish(id, saved ? { status: saved.done ? 'done' : 'paused', loaded: saved.loaded } : IDLE);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useOlderHistory = (chatId: EntityId) => useSyncExternalStore(subscribe, () => states.get(String(chatId)) ?? IDLE, () => IDLE);
