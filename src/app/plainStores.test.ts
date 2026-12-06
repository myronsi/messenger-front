import { configureStore } from '@reduxjs/toolkit';
import { afterEach, expect, it, vi } from 'vitest';
import { chatApi } from '@/entities/chat';
import { messengerApi } from '@/shared/api/baseApi';
import { createQueryCache } from '@/shared/api/queryCache';
import { encryptText, readEnvelope, resetEncryptedTextCache, setEncryptedTextProvider, type Envelope } from '@/shared/lib/encryptedText';
import { cachedQueryEndpoints } from './cachedQueries';

const memory = vi.hoisted(() => new Map<string, Map<string, unknown>>());
const SECRET = 'meet me at the old bridge';
const CAPTION = 'holiday caption';
const FILE_NAME = 'passport-scan.pdf';
const FRANKING_KEY = 'franking-key-AAAA';
const EMOJI = '🦄';

vi.mock('@/shared/api/indexedStore', () => {
  const scope = JSON.stringify(['api', '1', 's1']);
  const answer = <T,>(result: T) => {
    const request = { result, onsuccess: null as null | (() => void), onerror: null as null | (() => void) };
    queueMicrotask(() => request.onsuccess?.());
    return request;
  };
  const database = (name: string) => {
    const rows = memory.get(name) ?? new Map<string, unknown>();
    memory.set(name, rows);
    const store = {
      put: (value: unknown, key: unknown) => { rows.set(String(key), structuredClone(value)); return answer(key); },
      get: (key: unknown) => answer(rows.get(String(key))),
      delete: (key: unknown) => { rows.delete(String(key)); return answer(undefined); },
      getAllKeys: () => answer([...rows.keys()]),
      openCursor: () => answer(null),
      index: () => ({ getAllKeys: () => answer([...rows.keys()]) }),
    };
    return { transaction: () => ({ objectStore: () => store }) };
  };
  return {
    sessionScope: () => scope,
    scopedKey: (owner: string, key: string) => JSON.stringify([owner, key]),
    indexedStore: (name: string) => () => Promise.resolve(database(name)),
    keepNewest: () => undefined,
  };
});

const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c2VhbGVk', session_id: 's', sender_key: 'k', device_id: 'd' } as Envelope;
const encryptedChat = {
  id: '7', type: 'direct', name: 'Anna', encrypted_since: '2026-12-01T10:00:00Z', peer: { id: '2', username: 'anna', display_name: 'Anna' },
  last_message: { id: '100', chat_id: '7', type: 'text', content: '', encrypted: envelope, created_at: '2026-12-01T10:05:00Z', sender: { id: '2', display_name: 'Anna' },
    reactions: [], attachments: [],
  },
};

vi.mock('@/shared/api/users', () => ({
  listChats: async () => [encryptedChat],
  rememberChatList: () => undefined,
  resolveUsername: async () => null,
}));

afterEach(() => {
  setEncryptedTextProvider(null);
  resetEncryptedTextCache();
  memory.clear();
});

it('keeps decrypted text, captions, file names, franking keys and reaction emoji out of both plain stores', async () => {
  setEncryptedTextProvider({
    ownUserId: () => '1',
    encrypt: async () => ({ envelope, frankingKey: FRANKING_KEY, frankingCommitment: 'commitment' }),
    read: async () => ({ kind: 'text', text: SECRET, confirmed: true, frankingKey: FRANKING_KEY, content: { caption: CAPTION, file_name: FILE_NAME, emoji: EMOJI } }),
    subscribe: () => () => undefined,
  });
  const store = configureStore({
    reducer: { [messengerApi.reducerPath]: messengerApi.reducer },
    middleware: (defaults) => defaults().concat(createQueryCache({ endpoints: cachedQueryEndpoints }).middleware, messengerApi.middleware),
  });

  await expect(readEnvelope({ chatId: '7', senderId: '2', messageId: '100', envelope })).resolves.toMatchObject({ kind: 'text', text: SECRET });
  await encryptText({ chatId: '7', memberIds: ['2'], body: SECRET, content: { caption: CAPTION } });
  await store.dispatch(chatApi.endpoints.getOneOnOneChats.initiate('me'));
  store.dispatch(chatApi.util.updateQueryData('getOneOnOneChats', 'me', (draft) => {
    const last = draft.chats[0].last_message;
    if (last) Object.assign(last, { content: `${SECRET} ${CAPTION} ${FILE_NAME} ${EMOJI}` });
  }));

  await vi.waitFor(() => expect(memory.get('messenger-chat-snapshots')?.size).toBe(1));
  const persisted = JSON.stringify([...memory].map(([name, rows]) => [name, [...rows.values()]]));
  expect(persisted).toContain('c2VhbGVk');
  for (const secret of [SECRET, CAPTION, FILE_NAME, FRANKING_KEY, EMOJI]) expect(persisted).not.toContain(secret);
  expect(cachedQueryEndpoints.filter((name) => /^get(Message|Chat|OneOnOne|GroupChats|Pinned|Reaction|Poll|Import)|search/i.test(name))).toEqual([]);
});
