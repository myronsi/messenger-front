import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAccountStorage } from '@/shared/auth/accountStorage';
import { decryptedCacheIdle, flushDecryptedWrites, setDecryptedBackend } from './decryptedCache';
import type { DecryptedBackend, DecryptedOwner, SealedRecord } from './decryptedStore';
import {
  envelopeText, forgetEncryptedChat, forgetEncryptedTexts, keepEncryptedChatsOnly, setEncryptedTextProvider, wipeDecryptedTexts,
  type EncryptedTextProvider, type EnvelopeToRead,
} from './encryptedText';

const state = vi.hoisted(() => ({ scope: 'scope-a' as string | null }));

vi.mock('@/shared/api/indexedStore', () => ({ sessionScope: () => state.scope }));
vi.mock('./e2eeFlag', () => ({ isE2eeEnabled: () => true }));

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'cipher', session_id: 's', sender_key: 'k', device_id: 'd' };
const readOf = (messageId: string, chatId = 'chat', ciphertext = `cipher-${chatId}-${messageId}`): EnvelopeToRead => ({
  chatId, senderId: 'ben', messageId, envelope: { ...envelope, ciphertext },
});
const HELLO = { kind: 'text', text: 'hello', confirmed: true, frankingKey: 'fk', frankingCommitment: 'fc' } as const;

const memoryBackend = () => {
  let owner: DecryptedOwner | undefined;
  const records = new Map<string, SealedRecord>();
  const backend: DecryptedBackend = {
    owner: async () => owner,
    reset: async (next) => {
      records.clear();
      owner = next;
    },
    records: async () => [...records.values()],
    put: async (list) => list.forEach((record) => records.set(record.place, record)),
    delete: async (places) => places.forEach((place) => records.delete(place)),
    placesOf: async (chatId) => [...records.keys()].filter((place) => chatId === undefined || place.startsWith(`${chatId}|`)),
    destroy: vi.fn(async () => {
      records.clear();
      owner = undefined;
    }),
  };
  return { backend, records, owner: () => owner };
};

const provider = (result: Awaited<ReturnType<EncryptedTextProvider['read']>>) => {
  const listeners = new Set<() => void>();
  return {
    ownUserId: () => 'anna',
    encrypt: vi.fn(),
    read: vi.fn(async () => result),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    changed: () => listeners.forEach((listener) => listener()),
  };
};

const decryptAndKeep = async (reads: EnvelopeToRead[]) => {
  const source = provider(HELLO);
  setEncryptedTextProvider(source);
  reads.forEach((read) => envelopeText(read));
  await vi.waitFor(() => reads.forEach((read) => expect(envelopeText(read)).toEqual(HELLO)));
  await flushDecryptedWrites();
};

const reload = async (memory: ReturnType<typeof memoryBackend>) => {
  setEncryptedTextProvider(null);
  setDecryptedBackend(memory.backend);
  await decryptedCacheIdle();
};

describe('decrypted text cache', () => {
  let memory: ReturnType<typeof memoryBackend>;

  beforeEach(async () => {
    state.scope = 'scope-a';
    memory = memoryBackend();
    setDecryptedBackend(memory.backend);
    await decryptedCacheIdle();
  });

  afterEach(() => {
    setEncryptedTextProvider(null);
    setDecryptedBackend(null);
  });

  it('shows a text decrypted before the refresh at once, before the runtime starts', async () => {
    await decryptAndKeep([readOf('1')]);
    await reload(memory);

    expect(envelopeText(readOf('1'))).toEqual(HELLO);
  });

  it('keeps the texts encrypted at rest under a key that cannot be exported', async () => {
    await decryptAndKeep([readOf('1')]);

    const [record] = memory.records.values();
    expect(new TextDecoder().decode(record.data)).not.toContain('hello');
    expect(memory.owner()?.key.extractable).toBe(false);
  });

  it('does not show a kept text for an edited message and forgets it', async () => {
    await decryptAndKeep([readOf('1')]);
    await reload(memory);

    expect(envelopeText(readOf('1', 'chat', 'edited'))).toEqual({ kind: 'unavailable' });
    await decryptedCacheIdle();
    expect(memory.records.size).toBe(0);
  });

  it('rejects a kept record moved to another message', async () => {
    await decryptAndKeep([readOf('1')]);
    const [record] = memory.records.values();
    memory.records.clear();
    memory.records.set('chat|2', { ...record, place: 'chat|2' });
    await reload(memory);

    expect(envelopeText(readOf('2'))).toEqual({ kind: 'unavailable' });
    expect(memory.records.size).toBe(0);
  });

  it('forgets deleted messages, cleared history and chats that are gone', async () => {
    await decryptAndKeep([readOf('1'), readOf('2'), readOf('3'), readOf('4', 'other'), readOf('5', 'left')]);

    forgetEncryptedTexts('chat', ['3']);
    forgetEncryptedChat('chat', '1');
    forgetEncryptedChat('other');
    keepEncryptedChatsOnly(['chat', 'other']);
    await decryptedCacheIdle();

    expect([...memory.records.keys()]).toEqual(['chat|2']);
    await reload(memory);
    expect(envelopeText(readOf('2'))).toEqual(HELLO);
    expect(envelopeText(readOf('1'))).toEqual({ kind: 'unavailable' });
  });

  it('wipes the cache and its key when the account is cleared at sign-out', async () => {
    await decryptAndKeep([readOf('1')]);
    const key = memory.owner()?.key;

    clearAccountStorage();
    await decryptedCacheIdle();

    expect(memory.backend.destroy).toHaveBeenCalled();
    expect(envelopeText(readOf('1'))).toEqual({ kind: 'reading' });
    expect(memory.owner()?.key).not.toBe(key);
  });

  it('wipes the cache and its key when protection is set up again', async () => {
    await decryptAndKeep([readOf('1')]);
    const key = memory.owner()?.key;

    await wipeDecryptedTexts();
    await reload(memory);

    expect(memory.backend.destroy).toHaveBeenCalled();
    expect(memory.records.size).toBe(0);
    expect(memory.owner()?.key).not.toBe(key);
    expect(envelopeText(readOf('1'))).toEqual({ kind: 'unavailable' });
  });

  it('creates the key under a lock shared by all tabs, so two first opens agree on one key', async () => {
    const held: string[] = [];
    const request = vi.fn(async (name: string, task: () => Promise<unknown>) => {
      held.push(name);
      return task();
    });
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
    try {
      state.scope = 'scope-c';
      await reload(memory);
      expect(held).toEqual(['messenger-decrypted-texts-owner']);
      expect(memory.owner()).toMatchObject({ scope: 'scope-c' });
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });

  it('starts over with a new key for another session', async () => {
    await decryptAndKeep([readOf('1')]);
    const key = memory.owner()?.key;

    state.scope = 'scope-b';
    await reload(memory);

    expect(memory.records.size).toBe(0);
    expect(memory.owner()).toMatchObject({ scope: 'scope-b' });
    expect(memory.owner()?.key).not.toBe(key);
    expect(envelopeText(readOf('1'))).toEqual({ kind: 'unavailable' });
  });

  it('checks a kept text again once the runtime is ready and shows the fresh result', async () => {
    await decryptAndKeep([readOf('1')]);
    await reload(memory);
    expect(envelopeText(readOf('1'))).toEqual(HELLO);

    const source = provider({ kind: 'waiting' });
    setEncryptedTextProvider(source);
    await vi.waitFor(() => expect(source.read).toHaveBeenCalled());
    expect(envelopeText(readOf('1'))).toEqual(HELLO);

    source.read.mockResolvedValue({ kind: 'text', text: 'hello', confirmed: false });
    source.changed();

    await vi.waitFor(() => expect(envelopeText(readOf('1'))).toEqual({ kind: 'text', text: 'hello', confirmed: false }));
  });

  it('still knows after a reload where an envelope belongs, so a replay shown first cannot take the real message over (L84)', async () => {
    await decryptAndKeep([readOf('1')]);
    await reload(memory);
    const replay = readOf('9', 'chat', 'cipher-chat-1');
    setEncryptedTextProvider(provider(HELLO));

    expect(envelopeText(replay)).toEqual({ kind: 'failed' });
    expect(envelopeText(readOf('1'))).toEqual(HELLO);
    await decryptedCacheIdle();
    expect([...memory.records.keys()]).toEqual(['chat|1']);
  });

  it('lets the envelope go with the kept text when the message is deleted', async () => {
    await decryptAndKeep([readOf('1')]);
    await reload(memory);
    forgetEncryptedTexts('chat', ['1']);
    const source = provider(HELLO);
    setEncryptedTextProvider(source);

    envelopeText(readOf('9', 'chat', 'cipher-chat-1'));

    await vi.waitFor(() => expect(envelopeText(readOf('9', 'chat', 'cipher-chat-1'))).toEqual(HELLO));
  });

  it('replaces a kept text that no longer decrypts', async () => {
    await decryptAndKeep([readOf('1')]);
    await reload(memory);
    expect(envelopeText(readOf('1'))).toEqual(HELLO);

    setEncryptedTextProvider(provider({ kind: 'failed' }));

    await vi.waitFor(() => expect(envelopeText(readOf('1'))).toEqual({ kind: 'failed' }));
    await decryptedCacheIdle();
    expect(memory.records.size).toBe(0);
  });
});
