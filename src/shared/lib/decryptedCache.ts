import { sessionScope } from '@/shared/api/indexedStore';
import { subscribeToAccessToken } from '@/shared/auth/session';
import { isE2eeEnabled } from './e2eeFlag';
import { idbDecryptedBackend, type DecryptedBackend, type SealedRecord } from './decryptedStore';
import type { EnvelopeText } from './encryptedText';

export type CachedText = Extract<EnvelopeText, { kind: 'text' }>;

interface Kept {
  envelopeKey: string;
  entry: CachedText;
}

interface Opened {
  scope: string;
  key: Promise<CryptoKey | null>;
}

export const MAX_DECRYPTED_ENTRIES = 3000;
const OWNER_LOCK = 'messenger-decrypted-texts-owner';
const WRITE_DELAY_MS = 300;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const boundTo = (scope: string, place: string) => encoder.encode(`${scope}\n${place}`);

let backend: DecryptedBackend | null = typeof indexedDB === 'undefined' ? null : idbDecryptedBackend();
let opened: Opened | null = null;
let kept = new Map<string, Kept>();
let keptBy = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();
let writeTimer: ReturnType<typeof setTimeout> | undefined;
const writes = new Map<string, Kept>();
const listeners = new Set<() => void>();

const dropKept = (place: string) => {
  const item = kept.get(place);
  if (item && keptBy.get(item.envelopeKey) === place) keptBy.delete(item.envelopeKey);
  kept.delete(place);
};

const clearKept = () => {
  kept = new Map();
  keptBy = new Map();
};

const serial = <T>(task: () => Promise<T>) => {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
};

const quietly = (task: () => Promise<unknown>) => { void serial(task).catch(() => undefined); };

const seal = async (scope: string, key: CryptoKey, place: string, item: Kept): Promise<SealedRecord> => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = encoder.encode(JSON.stringify(item));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: boundTo(scope, place) }, key, plain);
  return { place, savedAt: Date.now(), iv, data };
};

const unseal = async (scope: string, key: CryptoKey, record: SealedRecord): Promise<Kept | null> => {
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv, additionalData: boundTo(scope, record.place) }, key, record.data);
    const item = JSON.parse(decoder.decode(plain)) as Kept;
    return typeof item.envelopeKey === 'string' && item.entry?.kind === 'text' && typeof item.entry.text === 'string' ? item : null;
  } catch {
    return null;
  }
};

const exclusive = async (task: () => Promise<CryptoKey>): Promise<CryptoKey> => (
  typeof navigator !== 'undefined' && navigator.locks ? await navigator.locks.request(OWNER_LOCK, task) : task()
);

const ownerKey = (store: DecryptedBackend, scope: string) => exclusive(async () => {
  const owner = await store.owner().catch(() => undefined);
  if (owner?.scope === scope && owner.key) return owner.key;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await store.reset({ scope, key });
  return key;
});

const restore = async (store: DecryptedBackend, current: Opened) => {
  const key = await current.key;
  if (!key || opened !== current) return;
  const records = (await store.records()).sort((a, b) => b.savedAt - a.savedAt);
  const items = await Promise.all(records.map((record) => unseal(current.scope, key, record)));
  if (opened !== current) return;
  const dropped: string[] = [];
  const restored = new Map<string, Kept>();
  records.forEach((record, index) => {
    const item = items[index];
    if (item && restored.size < MAX_DECRYPTED_ENTRIES) restored.set(record.place, item);
    else dropped.push(record.place);
  });
  for (const [place, item] of restored) if (!kept.has(place)) kept.set(place, item);
  for (const [place, item] of restored) if (kept.get(place) === item) keptBy.set(item.envelopeKey, place);
  if (dropped.length) await store.delete(dropped);
  listeners.forEach((listener) => listener());
};

const openFor = (store: DecryptedBackend, scope: string) => {
  const current: Opened = { scope, key: Promise.resolve(null) };
  current.key = serial(() => ownerKey(store, scope)).catch(() => null);
  opened = current;
  quietly(() => restore(store, current));
};

let following = false;

export const followDecryptedScope = () => {
  const enabled = !!backend && isE2eeEnabled();
  if (enabled && !following) {
    following = true;
    subscribeToAccessToken(() => followDecryptedScope());
  }
  const scope = enabled ? sessionScope() : null;
  if (opened && opened.scope === scope) return;
  opened = null;
  clearKept();
  writes.clear();
  if (backend && scope) openFor(backend, scope);
};

const flushWrites = () => {
  writeTimer = undefined;
  const current = opened;
  const store = backend;
  if (!current || !store || !writes.size) return;
  const items = [...writes];
  writes.clear();
  quietly(async () => {
    const key = await current.key;
    if (!key || opened !== current) return;
    await store.put(await Promise.all(items.map(([place, item]) => seal(current.scope, key, place, item))));
  });
};

export const keptText = (place: string, envelopeKey: string): CachedText | undefined => {
  const hit = kept.get(place);
  return hit?.envelopeKey === envelopeKey ? hit.entry : undefined;
};

export const keptPlaceOf = (envelopeKey: string) => keptBy.get(envelopeKey);

export const forgetStaleText = (place: string | null, envelopeKey: string) => {
  const hit = place === null ? undefined : kept.get(place);
  if (place !== null && hit && hit.envelopeKey !== envelopeKey) forgetPlaces([place]);
  return undefined;
};

export const keepText = (place: string, envelopeKey: string, entry: CachedText) => {
  if (!opened) return;
  const item = { envelopeKey, entry };
  const before = kept.get(place);
  if (before && keptBy.get(before.envelopeKey) === place) keptBy.delete(before.envelopeKey);
  kept.set(place, item);
  if (!keptBy.has(envelopeKey)) keptBy.set(envelopeKey, place);
  writes.set(place, item);
  writeTimer ??= setTimeout(flushWrites, WRITE_DELAY_MS);
};

export function forgetPlaces(places: string[]) {
  if (!places.length) return;
  places.forEach((place) => {
    dropKept(place);
    writes.delete(place);
  });
  const store = backend;
  if (store && opened) quietly(() => store.delete(places));
}

const placeId = (place: string) => place.slice(place.indexOf('|') + 1);

const upTo = (beforeId: string) => (place: string) => {
  try {
    return BigInt(placeId(place)) <= BigInt(beforeId);
  } catch {
    return false;
  }
};

export const forgetChatPlaces = (chatId: string, beforeId?: string) => {
  const matches = beforeId === undefined ? () => true : upTo(beforeId);
  const inChat = (place: string) => place.startsWith(`${chatId}|`) && matches(place);
  for (const place of [...kept.keys()]) if (inChat(place)) dropKept(place);
  for (const place of [...writes.keys()]) if (inChat(place)) writes.delete(place);
  const store = backend;
  if (store && opened) quietly(async () => {
    const places = (await store.placesOf(chatId)).filter(inChat);
    if (places.length) await store.delete(places);
  });
};

const chatOf = (place: string) => place.slice(0, place.indexOf('|'));

export const forgetChatsExcept = (live: Set<string>) => {
  const gone = (place: string) => !live.has(chatOf(place));
  for (const place of [...kept.keys()]) if (gone(place)) dropKept(place);
  for (const place of [...writes.keys()]) if (gone(place)) writes.delete(place);
  const store = backend;
  if (store && opened) quietly(async () => {
    const places = (await store.placesOf()).filter(gone);
    if (places.length) await store.delete(places);
  });
};

export const wipeDecryptedCache = () => {
  clearTimeout(writeTimer);
  writeTimer = undefined;
  opened = null;
  clearKept();
  writes.clear();
  const store = backend;
  const done = store ? serial(() => store.destroy()).catch(() => undefined) : Promise.resolve();
  followDecryptedScope();
  return done;
};

export const forgetEncryptedTexts = (chatId: string | number, messageIds: (string | number)[]) => (
  forgetPlaces(messageIds.map((messageId) => `${chatId}|${messageId}`))
);

export const forgetEncryptedChat = (chatId: string | number, beforeMessageId?: string | number) => (
  forgetChatPlaces(String(chatId), beforeMessageId === undefined ? undefined : String(beforeMessageId))
);

export const keepEncryptedChatsOnly = (chatIds: Iterable<string | number>) => forgetChatsExcept(new Set([...chatIds].map(String)));

export const onKeptTexts = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const decryptedCacheIdle = () => queue.then(() => undefined);

export const setDecryptedBackend = (next: DecryptedBackend | null) => {
  clearTimeout(writeTimer);
  writeTimer = undefined;
  backend = next;
  opened = null;
  clearKept();
  writes.clear();
  queue = Promise.resolve();
  followDecryptedScope();
};

export const flushDecryptedWrites = () => {
  clearTimeout(writeTimer);
  flushWrites();
  return decryptedCacheIdle();
};

followDecryptedScope();
