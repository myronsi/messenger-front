import { useEffect, useSyncExternalStore } from 'react';
import type { components } from '@/shared/api/generated/schema';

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
}

export type EnvelopeText =
  | { kind: 'text'; text: string; confirmed: boolean; content?: Record<string, unknown> }
  | { kind: 'reading' }
  | { kind: 'waiting' }
  | { kind: 'unverified' }
  | { kind: 'failed' }
  | { kind: 'unavailable' };

export interface EncryptedTextProvider {
  ownUserId(): string | null;
  encrypt(text: TextToEncrypt): Promise<Envelope>;
  read(read: EnvelopeToRead): Promise<Exclude<EnvelopeText, { kind: 'reading' | 'unavailable' }>>;
  subscribe(listener: () => void): () => void;
}

export type DecryptedTextListener = (read: EnvelopeToRead, text: string) => void;

const READING: EnvelopeText = { kind: 'reading' };
const UNAVAILABLE: EnvelopeText = { kind: 'unavailable' };
const WANTED_MAX = 2000;
const pending = () => (provider ? READING : UNAVAILABLE);
const cache = new Map<string, EnvelopeText>();
const running = new Set<string>();
const wanted = new Map<string, EnvelopeToRead>();
const listeners = new Set<() => void>();
const textListeners = new Set<DecryptedTextListener>();
let provider: EncryptedTextProvider | null = null;
let generation = 0;
let stopProvider: (() => void) | null = null;

const keyOf = (senderId: string, envelope: Envelope) => `${senderId}|${envelope.session_id}|${envelope.ciphertext}`;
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
  if (result.kind === 'text') textListeners.forEach((listener) => listener(read, result.text));
};

const retryUnsettled = () => {
  generation += 1;
  for (const [key, entry] of cache) if (!settled(entry)) cache.delete(key);
  notify();
  for (const [key, read] of [...wanted]) startReading(key, read);
};

export const setEncryptedTextProvider = (next: EncryptedTextProvider | null) => {
  stopProvider?.();
  provider = next;
  if (!next) wanted.clear();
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

export const encryptText = async (text: TextToEncrypt) => {
  if (!provider) throw new EncryptionUnavailable();
  const envelope = await provider.encrypt(text);
  const own = provider.ownUserId();
  if (own) cache.set(keyOf(own, envelope), { kind: 'text', text: text.body, confirmed: true, ...(text.content ? { content: text.content } : {}) });
  return envelope;
};

function startReading(key: string, read: EnvelopeToRead) {
  if (settled(cache.get(key))) return;
  want(key, read);
  if (!provider || running.has(key)) return;
  running.add(key);
  const reading = provider;
  const started = generation;
  void reading.read(read).catch(() => ({ kind: 'waiting' }) as const).then((result) => {
    running.delete(key);
    if (provider !== reading) return;
    if (started === generation || settled(result)) cache.set(key, result);
    finished(key, read, result);
    notify();
    if (started !== generation && !settled(result)) startReading(key, read);
  });
}

export const readEnvelope = async (read: EnvelopeToRead): Promise<EnvelopeText> => {
  const key = keyOf(read.senderId, read.envelope);
  const cached = cache.get(key);
  if (cached?.kind === 'text' || !provider) return cached ?? pending();
  const result = await provider.read(read).catch(() => ({ kind: 'waiting' }) as const);
  if (settled(result)) cache.set(key, result);
  finished(key, read, result);
  notify();
  return result;
};

export const envelopeText = (read: EnvelopeToRead): EnvelopeText => {
  const key = keyOf(read.senderId, read.envelope);
  const cached = cache.get(key);
  if (cached) return cached;
  startReading(key, read);
  return pending();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useEnvelopeText = (read: EnvelopeToRead | null): EnvelopeText | null => {
  const key = read ? keyOf(read.senderId, read.envelope) : null;
  const entry = useSyncExternalStore(subscribe, () => (key ? cache.get(key) ?? pending() : null));
  useEffect(() => {
    if (read && key && !cache.has(key)) startReading(key, read);
  });
  return entry;
};

export const useEncryptedTextVersion = () => useSyncExternalStore(subscribe, () => version);

export const resetEncryptedTextCache = () => {
  cache.clear();
  running.clear();
  wanted.clear();
  notify();
};
