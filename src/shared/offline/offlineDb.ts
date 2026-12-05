import type { EntityId } from '@/shared/api/entityId';
import { padId, unpadId, type MessageRecord, type OfflineBackend } from './backend';
import { markerToken, openBytes, openJson, pieceToken, sealBytes, sealJson, searchToken, type OfflineKeys, type Sealed } from './cipher';
import { hasLink, indexPieces, indexWords, matchesQuery, queryTerms, type QueryTerm } from './searchWords';

export interface OfflineMessage {
  id: EntityId;
  content?: unknown;
  poll?: { question?: unknown; options?: { text?: unknown }[] };
  contact?: unknown;
  location?: { title?: unknown } | null;
  encrypted?: { ciphertext?: unknown } | null;
  is_deleted?: boolean;
  decrypted_text?: string;
}

export type OfflineTextSource = (chatId: string, message: OfflineMessage) => string | null;

const words = (parts: unknown[]) => parts.filter((part): part is string => typeof part === 'string' && !!part).join(' ');

export const envelopeKey = (message: OfflineMessage) =>
  (message.encrypted && !message.is_deleted ? String(message.encrypted.ciphertext ?? '') : null);

export const searchableText = (message: OfflineMessage) => {
  const { content, poll, contact, location, encrypted } = message;
  if (encrypted) return message.is_deleted ? '' : message.decrypted_text ?? '';
  if (poll) return words([poll.question, ...(poll.options ?? []).map((option) => option.text)]);
  if (location) return words([location.title]);
  if (contact) return '';
  if (typeof content === 'string') return content;
  const { caption, file_name: fileName } = (content ?? {}) as { caption?: unknown; file_name?: unknown };
  return [caption, fileName].filter((part) => typeof part === 'string').join(' ');
};

export interface OfflineSearchHit<T> {
  chatId: string;
  message: T;
}

type Hit = { chatId: string; id: string };

const CURSOR = 'sync-cursor';
const SEALED = 'sealed';
const SCAN_PAGE = 200;
const SCAN_MAX = 2000;
const LINK_MARKER = 'link';

const recordSize = (record: MessageRecord) =>
  record.sealed.data.byteLength + record.tokens.reduce((total, token) => total + token.length, 0) + 64;
const hitKey = (hit: Hit) => `${hit.chatId}|${hit.id}`;
const newestFirst = (a: Hit, b: Hit) => (a.id < b.id ? 1 : -1);
const allOf = (lists: Hit[][]) => {
  const rest = lists.slice(1).map((list) => new Set(list.map(hitKey)));
  return lists[0].filter((hit) => rest.every((set) => set.has(hitKey(hit))));
};

const withText = (message: OfflineMessage, text: string | null): OfflineMessage => {
  const copy = { ...message };
  delete copy.decrypted_text;
  return text === null ? copy : { ...copy, decrypted_text: text };
};

export const createOfflineDb = (backend: OfflineBackend, keys: OfflineKeys, now = () => Date.now(), textOf: OfflineTextSource = () => null) => {
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };
  const tokensOf = (message: OfflineMessage) => {
    const text = searchableText(message);
    const tokens = indexWords(text).map((word) => searchToken(keys, word));
    if (message.encrypted && text) {
      tokens.push(...indexPieces(text).map((piece) => pieceToken(keys, piece)));
      if (hasLink(text)) tokens.push(markerToken(keys, LINK_MARKER));
    }
    return Promise.all(tokens);
  };
  const seal = async (chatId: string, message: OfflineMessage): Promise<MessageRecord> => {
    const sealed = await sealJson(keys, message);
    const record = { chatId, id: padId(message.id), sealed, size: 0, tokens: await tokensOf(message) };
    return { ...record, size: recordSize(record) };
  };
  const knownText = async (chatId: string, message: OfflineMessage) => {
    const envelope = envelopeKey(message);
    if (envelope === null) return null;
    const fresh = textOf(chatId, message);
    if (fresh !== null) return fresh;
    const existing = await backend.getMessage(chatId, padId(message.id));
    if (!existing) return null;
    const stored = await openJson<OfflineMessage>(keys, existing.sealed);
    return envelopeKey(stored) === envelope ? stored.decrypted_text ?? null : null;
  };
  const store = (chatId: EntityId, messages: OfflineMessage[]) => serial(async () => {
    if (!messages.length) return;
    const id = String(chatId);
    const records = await Promise.all(messages.map(async (message) => seal(id, withText(message, await knownText(id, message)))));
    await backend.putMessages(records);
    await backend.ensureChat(id);
  });
  const open = <T>(records: MessageRecord[]) => Promise.all(records.map((record) => openJson<T>(keys, record.sealed)));
  const scanChat = async <T>(chatId: string, accept: (message: T) => boolean, limit: number) => {
    const found: { id: string; hit: OfflineSearchHit<T> }[] = [];
    let before: string | null = null;
    for (let scanned = 0; scanned < SCAN_MAX && found.length < limit; scanned += SCAN_PAGE) {
      const records = await backend.readBefore(chatId, before, SCAN_PAGE);
      for (const record of records) {
        const message = await openJson<T>(keys, record.sealed);
        if (found.length < limit && accept(message)) found.push({ id: record.id, hit: { chatId, message } });
      }
      if (records.length < SCAN_PAGE) break;
      before = records[records.length - 1].id;
    }
    return found;
  };
  const termHits = async (term: QueryTerm, inScope: (hit: Hit) => boolean) => {
    const lookup = async (token: Promise<string>) => (await backend.byToken(await token)).filter(inScope);
    const byPrefix = await lookup(searchToken(keys, term.prefix));
    if (!term.pieces.length) return byPrefix;
    const byPieces = allOf(await Promise.all(term.pieces.map((piece) => lookup(pieceToken(keys, piece)))));
    const merged = new Map(byPrefix.map((hit) => [hitKey(hit), hit]));
    byPieces.forEach((hit) => merged.set(hitKey(hit), hit));
    return [...merged.values()];
  };
  const sealedValues = async () => (await backend.getMeta<Record<string, Sealed>>(SEALED)) ?? {};

  return {
    storeMessages: store,
    async updateMessage(chatId: EntityId, message: OfflineMessage) {
      if (await backend.getMessage(String(chatId), padId(message.id))) await store(chatId, [message]);
    },
    indexText: (chatId: EntityId, messageId: EntityId, envelope: string, text: string) => serial(async () => {
      const id = String(chatId);
      const record = await backend.getMessage(id, padId(messageId));
      if (!record) return false;
      const message = await openJson<OfflineMessage>(keys, record.sealed);
      if (envelopeKey(message) !== envelope || message.decrypted_text === text) return false;
      await backend.putMessages([await seal(id, withText(message, text))]);
      return true;
    }),
    removeMessages: (chatId: EntityId, ids: EntityId[]) => backend.deleteMessages(String(chatId), ids.map(padId)),
    clearUpTo: (chatId: EntityId, id: EntityId) => backend.deleteUpTo(String(chatId), padId(id)),
    dropChat: (chatId: EntityId) => backend.deleteChat(String(chatId)),
    openedChat: (chatId: EntityId) => backend.touchChat(String(chatId), now()),
    async chatIds() {
      return (await backend.chats()).map((chat) => chat.chatId);
    },
    async readLatest<T>(chatId: EntityId, limit: number) {
      return (await open<T>(await backend.readBefore(String(chatId), null, limit))).reverse();
    },
    async readOlder<T>(chatId: EntityId, beforeId: EntityId, limit: number) {
      return (await open<T>(await backend.readBefore(String(chatId), padId(beforeId), limit))).reverse();
    },
    async readNewer<T>(chatId: EntityId, afterId: EntityId, limit: number) {
      return open<T>(await backend.readAfter(String(chatId), padId(afterId), limit));
    },
    async newestId(chatId: EntityId) {
      const [newest] = await backend.readBefore(String(chatId), null, 1);
      return newest ? unpadId(newest.id) : null;
    },
    async oldestId(chatId: EntityId) {
      const [oldest] = await backend.readAfter(String(chatId), '', 1);
      return oldest ? unpadId(oldest.id) : null;
    },
    async search<T extends OfflineMessage>(
      query: string, chatId?: EntityId | null, limit = 100, accept: (message: T) => boolean = () => true,
    ): Promise<OfflineSearchHit<T>[]> {
      const terms = queryTerms(query);
      if (!terms.length) return [];
      const inScope = (hit: Hit) => chatId == null || hit.chatId === String(chatId);
      const candidates = allOf(await Promise.all(terms.map((term) => termHits(term, inScope)))).sort(newestFirst);
      const hits: OfflineSearchHit<T>[] = [];
      for (const candidate of candidates) {
        if (hits.length >= limit) break;
        const record = await backend.getMessage(candidate.chatId, candidate.id);
        if (!record) continue;
        const message = await openJson<T>(keys, record.sealed);
        if (matchesQuery(searchableText(message), query, !!message.encrypted) && accept(message)) hits.push({ chatId: candidate.chatId, message });
      }
      return hits;
    },
    async linkMessages<T extends OfflineMessage>(chatId: EntityId, limit = 100): Promise<T[]> {
      const token = await markerToken(keys, LINK_MARKER);
      const hits = (await backend.byToken(token)).filter((hit) => hit.chatId === String(chatId)).sort(newestFirst).slice(0, limit);
      const records = await Promise.all(hits.map((hit) => backend.getMessage(hit.chatId, hit.id)));
      return open<T>(records.filter((record): record is MessageRecord => !!record));
    },
    async latest<T extends OfflineMessage>(accept: (message: T) => boolean, limit = 100, chatId?: EntityId | null): Promise<OfflineSearchHit<T>[]> {
      const chats = chatId == null ? (await backend.chats()).map((chat) => chat.chatId) : [String(chatId)];
      const found = (await Promise.all(chats.map((id) => scanChat(id, accept, limit)))).flat();
      return found.sort((a, b) => (a.id < b.id ? 1 : -1)).slice(0, limit).map(({ hit }) => hit);
    },
    async saveMedia(url: string, blob: Blob, lifetime = Infinity) {
      const sealed = await sealBytes(keys, await blob.arrayBuffer());
      await backend.putMedia({ url, sealed, type: blob.type, size: sealed.data.byteLength, usedAt: now(), expiresAt: now() + lifetime });
    },
    async loadMedia(url: string) {
      const record = await backend.getMedia(url);
      if (!record) return undefined;
      void backend.touchMedia(url, now()).catch(() => undefined);
      const blob = new Blob([await openBytes(keys, record.sealed)], { type: record.type });
      return { blob, fresh: (record.expiresAt ?? 0) > now() };
    },
    async usage() {
      const { messages, media } = await backend.usage();
      return { messages, media, total: messages + media };
    },
    async enforceCap(capBytes: number | null) {
      if (capBytes === null) return;
      let { total } = await this.usage();
      if (total <= capBytes) return;
      const media = await backend.mediaByAge();
      const dropMedia: string[] = [];
      for (const item of media) {
        if (total <= capBytes) break;
        dropMedia.push(item.url);
        total -= item.size;
      }
      if (dropMedia.length) await backend.deleteMedia(dropMedia);
      const chats = (await backend.chats()).sort((a, b) => a.openedAt - b.openedAt);
      for (const chat of chats) {
        if (total <= capBytes) break;
        await backend.deleteChat(chat.chatId);
        ({ total } = await this.usage());
      }
    },
    getCursor: () => backend.getMeta<string>(CURSOR),
    setCursor: (cursor: string) => backend.setMeta(CURSOR, cursor),
    async getSealed<T>(name: string) {
      const sealed = (await sealedValues())[name];
      return sealed ? openJson<T>(keys, sealed) : undefined;
    },
    async setSealed(name: string, value: unknown) {
      const sealed = await sealJson(keys, value);
      await backend.setMeta(SEALED, { ...await sealedValues(), [name]: sealed });
    },
    clearSealed: () => backend.setMeta(SEALED, {}),
    clearData: () => backend.clearData(),
  };
};

export type OfflineDb = ReturnType<typeof createOfflineDb>;
