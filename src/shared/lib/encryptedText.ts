import { useEffect, useSyncExternalStore } from 'react';
import type { components } from '@/shared/api/generated/schema';
import { onAccountCleared } from '@/shared/auth/accountStorage';
import { forgetPlaces, forgetStaleText, keepText, keptPlaceOf, keptText, onKeptTexts, wipeDecryptedCache } from './decryptedCache';

export type Envelope = components['schemas']['E2EEEnvelope'];

export interface EnvelopeToRead {
  chatId: string;
  senderId: string;
  messageId: string;
  sentAt?: string;
  envelope: Envelope;
}

export interface TextToEncrypt {
  chatId: string;
  memberIds: string[];
  body: string;
  content?: Record<string, unknown>;
  keepOwn?: boolean;
}

export interface SealedText {
  envelope: Envelope;
  frankingKey: string;
  frankingCommitment: string;
}

export type EnvelopeText =
  | {
    kind: 'text'; text: string; confirmed: boolean; frankingKey?: string; frankingCommitment?: string;
    content?: Record<string, unknown>; header?: Record<string, unknown>;
  }
  | { kind: 'reading' }
  | { kind: 'waiting' }
  | { kind: 'unverified' }
  | { kind: 'failed' }
  | { kind: 'unavailable' };

export interface EncryptedTextProvider {
  ownUserId(): string | null;
  encrypt(text: TextToEncrypt): Promise<SealedText>;
  read(read: EnvelopeToRead): Promise<Exclude<EnvelopeText, { kind: 'reading' | 'unavailable' }>>;
  setRotation?(chatId: string, messages: number | null): void;
  subscribe(listener: () => void): () => void;
}

export type DecryptedTextListener = (read: EnvelopeToRead, text: string, header?: Record<string, unknown>) => void;

const READING: EnvelopeText = { kind: 'reading' };
const UNAVAILABLE: EnvelopeText = { kind: 'unavailable' };
const FAILED: EnvelopeText = { kind: 'failed' };
const WAITING = { kind: 'waiting' } as const;
const WANTED_MAX = 2000;
export const OWN_SENDS_MAX = 200;
const pending = () => (provider ? READING : UNAVAILABLE);
const cache = new Map<string, EnvelopeText>();
const latest = new Map<string, EnvelopeText>();
const bindings = new Map<string, string>();
const ownSends = new Map<string, EnvelopeText>();
const running = new Set<string>();
const wanted = new Map<string, EnvelopeToRead>();
const rechecks = new Map<string, EnvelopeToRead>();
const checking = new Set<string>();
const mounted = new Map<string, number>();
const listeners = new Set<() => void>();
const textListeners = new Set<DecryptedTextListener>();
let provider: EncryptedTextProvider | null = null;
let generation = 0;
let stopProvider: (() => void) | null = null;

const envelopeKeyOf = (senderId: string, envelope: Envelope) => `${senderId}|${envelope.session_id}|${envelope.ciphertext}`;
const placeOf = (read: EnvelopeToRead) => (read.chatId && read.messageId ? `${read.chatId}|${read.messageId}` : null);
const keyOf = (read: EnvelopeToRead) => {
  const place = placeOf(read);
  return place ? `${place}|${envelopeKeyOf(read.senderId, read.envelope)}` : null;
};
const ownKeyOf = (read: Pick<EnvelopeToRead, 'chatId' | 'senderId' | 'envelope'>) => `${read.chatId}|${envelopeKeyOf(read.senderId, read.envelope)}`;

const replayed = (read: EnvelopeToRead) => {
  const envelopeKey = envelopeKeyOf(read.senderId, read.envelope);
  const bound = keptPlaceOf(envelopeKey) ?? bindings.get(envelopeKey);
  return bound !== undefined && bound !== placeOf(read);
};

const bind = (read: EnvelopeToRead) => {
  const place = placeOf(read);
  const envelopeKey = envelopeKeyOf(read.senderId, read.envelope);
  if (place && !bindings.has(envelopeKey)) bindings.set(envelopeKey, place);
};

const store = (key: string, read: EnvelopeToRead, entry: EnvelopeText, persist = true) => {
  cache.set(key, entry);
  const place = placeOf(read);
  if (!place || entry.kind !== 'text') return;
  latest.set(place, entry);
  if (persist) keepText(place, envelopeKeyOf(read.senderId, read.envelope), entry);
};

const sameText = (a: EnvelopeText | undefined, b: EnvelopeText) => a?.kind === b.kind && JSON.stringify(a) === JSON.stringify(b);

const recheck = (key: string, read: EnvelopeToRead) => {
  rechecks.set(key, read);
  if (!provider || checking.has(key)) return;
  checking.add(key);
  const reading = provider;
  void reading.read(read).catch(() => WAITING).then((result) => {
    checking.delete(key);
    if (provider !== reading || !rechecks.has(key) || result.kind === 'waiting') return;
    rechecks.delete(key);
    if (sameText(cache.get(key), result)) return;
    const place = placeOf(read);
    if (result.kind === 'text') store(key, read, result);
    else {
      cache.set(key, result);
      if (place) latest.delete(place);
      if (place) forgetPlaces([place]);
    }
    notify();
  });
};

const peekFor = (read: EnvelopeToRead, key: string) => {
  if (replayed(read)) return FAILED;
  const hit = cache.get(key) ?? ownSends.get(ownKeyOf(read));
  if (hit) return hit;
  const place = placeOf(read);
  return place ? keptText(place, envelopeKeyOf(read.senderId, read.envelope)) : undefined;
};

const cachedFor = (read: EnvelopeToRead, key: string) => {
  const seen = peekFor(read, key);
  if (seen === FAILED || (seen && cache.get(key) === seen)) return seen;
  if (!seen) return forgetStaleText(placeOf(read), envelopeKeyOf(read.senderId, read.envelope));
  bind(read);
  const own = ownSends.get(ownKeyOf(read)) === seen;
  if (own) ownSends.delete(ownKeyOf(read));
  store(key, read, seen, own);
  if (!own) queueMicrotask(() => recheck(key, read));
  return seen;
};
let version = 0;
const notify = () => {
  version += 1;
  listeners.forEach((listener) => listener());
};
const settled = (entry: EnvelopeText | undefined) => entry?.kind === 'text' || entry?.kind === 'failed';

const want = (key: string, read: EnvelopeToRead) => {
  if (wanted.has(key)) return;
  if (wanted.size >= WANTED_MAX) wanted.delete(wanted.keys().next().value as string);
  wanted.set(key, read);
};

const finished = (key: string, read: EnvelopeToRead, result: EnvelopeText) => {
  if (!settled(result)) return;
  wanted.delete(key);
  if (result.kind !== 'text') return;
  const { text, header } = result;
  textListeners.forEach((listener) => (header ? listener(read, text, header) : listener(read, text)));
};

const visibleFirst = <T,>(entries: [string, T][]) => entries.sort(([a], [b]) => Number(mounted.has(b)) - Number(mounted.has(a)));

const retryUnsettled = () => {
  generation += 1;
  for (const [key, entry] of cache) if (!settled(entry)) cache.delete(key);
  notify();
  for (const [key, read] of visibleFirst([...wanted])) startReading(key, read);
  for (const [key, read] of visibleFirst([...rechecks])) recheck(key, read);
};

export const setEncryptedTextProvider = (next: EncryptedTextProvider | null) => {
  stopProvider?.();
  provider = next;
  if (!next) clearTexts();
  stopProvider = next ? next.subscribe(retryUnsettled) : null;
  retryUnsettled();
};

export const onDecryptedText = (listener: DecryptedTextListener) => {
  textListeners.add(listener);
  return () => { textListeners.delete(listener); };
};

export class EncryptionUnavailable extends Error {
  constructor() { super('End-to-end encryption is not available on this device.'); }
}

export const encryptionUserId = () => provider?.ownUserId() ?? null;

export const setKeyRotation = (chatId: string, messages: number | null) => provider?.setRotation?.(chatId, messages);

export const encryptText = async (text: TextToEncrypt) => {
  if (!provider) throw new EncryptionUnavailable();
  const { envelope, frankingKey, frankingCommitment } = await provider.encrypt(text);
  const own = text.keepOwn === false ? null : provider.ownUserId();
  if (own && ownSends.size >= OWN_SENDS_MAX) ownSends.delete(ownSends.keys().next().value as string);
  if (own) ownSends.set(ownKeyOf({ chatId: text.chatId, senderId: own, envelope }), {
    kind: 'text', text: text.body, confirmed: true, frankingKey, frankingCommitment, ...(text.content ? { content: text.content } : {}),
  });
  return { envelope, frankingCommitment };
};

function startReading(key: string, read: EnvelopeToRead) {
  if (settled(cache.get(key))) return;
  want(key, read);
  if (!provider || running.has(key)) return;
  bind(read);
  running.add(key);
  const reading = provider;
  const started = generation;
  void reading.read(read).catch(() => WAITING).then((result) => {
    running.delete(key);
    if (provider !== reading) return;
    if (started === generation || settled(result)) store(key, read, result);
    finished(key, read, result);
    notify();
    if (started !== generation && !settled(result)) startReading(key, read);
  });
}

export const readEnvelope = async (read: EnvelopeToRead): Promise<EnvelopeText> => {
  const key = keyOf(read);
  const cached = key ? cachedFor(read, key) : undefined;
  if (cached?.kind === 'text' || cached === FAILED || !provider) return cached ?? pending();
  if (key) bind(read);
  const result = await provider.read(read).catch(() => ({ kind: 'waiting' }) as const);
  if (!key) return result;
  if (settled(result)) store(key, read, result);
  finished(key, read, result);
  notify();
  return result;
};

export const peekEnvelope = async (read: EnvelopeToRead): Promise<EnvelopeText> => (
  provider ? provider.read(read).catch(() => ({ kind: 'waiting' }) as const) : UNAVAILABLE
);

export const envelopeText = (read: EnvelopeToRead): EnvelopeText => {
  const key = keyOf(read);
  if (!key) return pending();
  const cached = cachedFor(read, key);
  if (cached) return cached;
  startReading(key, read);
  return pending();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useEnvelopeText = (read: EnvelopeToRead | null): EnvelopeText | null => {
  const key = read ? keyOf(read) : null;
  const entry = useSyncExternalStore(subscribe, () => (read && key ? peekFor(read, key) ?? pending() : read ? pending() : null));
  useEffect(() => {
    if (read && key && !cachedFor(read, key)) startReading(key, read);
  });
  useEffect(() => {
    if (!key) return undefined;
    mounted.set(key, (mounted.get(key) ?? 0) + 1);
    return () => {
      const left = (mounted.get(key) ?? 1) - 1;
      if (left > 0) mounted.set(key, left);
      else mounted.delete(key);
    };
  }, [key]);
  return entry;
};

export const useEncryptedTextVersion = () => useSyncExternalStore(subscribe, () => version);

export const textAt = (chatId: string, messageId: string): EnvelopeText | null => latest.get(`${chatId}|${messageId}`) ?? null;

function clearTexts() {
  cache.clear();
  latest.clear();
  bindings.clear();
  ownSends.clear();
  running.clear();
  wanted.clear();
  rechecks.clear();
  checking.clear();
}

export const resetEncryptedTextCache = () => {
  clearTexts();
  void wipeDecryptedCache();
  notify();
};

export { forgetEncryptedChat, forgetEncryptedTexts, keepEncryptedChatsOnly, wipeDecryptedCache as wipeDecryptedTexts } from './decryptedCache';

onKeptTexts(notify);

onAccountCleared(resetEncryptedTextCache);
