import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { createRoomCrypto } from '../model/roomCrypto';
import type { SessionModule } from '../model/runtimeLoader';
import { protectHistory } from '../model/setup';
import type { SessionRecord } from '../model/storeKey';
import { createTextProvider } from '../model/textProvider';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, runtimes, sessionId, userId } from '../test/setupDevice';
import {
  askPages, decryptedPushText, decryptPushWith, LOCK_WAIT_MS, ownedSession, PAGE_TIMEOUT_MS, PUSH_DECRYPT_MESSAGE, pushText, type PushLocks, type PushTextDeps,
} from './pushText';

const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const benSession = 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21';
const anna = userId.slice(1, userId.indexOf(':'));
const ben = benId.slice(1, benId.indexOf(':'));
const chatId = '41';

type Device = Awaited<ReturnType<typeof device>>;

const protect = async (server: FakeKeyServer, deviceId: string, owner: string) => {
  const created = await device(server, deviceId, owner);
  await protectHistory({ runtime: created.runtime, api: created.api, reauth: async () => { server.reauth(deviceId); } }, createRecoveryKey());
  return created;
};

const providerOf = (owner: Device) => createTextProvider(async () => ({ runtime: owner.runtime }) as unknown as SessionModule, owner.api);

const freeLocks = (): PushLocks & { names: string[] } => {
  const names: string[] = [];
  return { names, request: async (name, _options, task) => { names.push(name); return task({ name }); } };
};

const heldLocks: PushLocks = { request: async (_name, _options, task) => task(null) };

const heldByWorker = (released: Promise<void> | null): PushLocks & { waits: number } => {
  const locks = {
    waits: 0,
    request: async <T,>(_name: string, options: { ifAvailable: true } | { signal: AbortSignal }, task: (lock: unknown) => Promise<T>) => {
      if ('ifAvailable' in options) return task(null);
      locks.waits += 1;
      const { signal } = options;
      await new Promise<void>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        void released?.then(resolve);
      });
      return task({});
    },
  };
  return locks;
};

const sealedRead = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };
const plainPush = { user_id: '7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21', chat_id: '41', message_id: '9002', sender_id: 'a', encrypted: true, preview: true, envelope: sealedRead };

const sealedPush = async (body: string) => {
  const server = new FakeKeyServer();
  const annaDevice = await protect(server, sessionId, userId);
  const benDevice = await protect(server, benSession, benId);
  const annaPage = providerOf(annaDevice);
  const earlier = await annaPage.encrypt({ chatId, memberIds: [ben], body: 'earlier' });
  const benPage = providerOf(benDevice);
  await vi.waitFor(async () => {
    benDevice.runtime.requestSync();
    expect(await benPage.read({ chatId, senderId: anna, messageId: '9000', envelope: earlier.envelope })).toMatchObject({ text: 'earlier' });
  }, { timeout: 15_000, interval: 50 });
  const { envelope } = await annaPage.encrypt({ chatId, memberIds: [ben], body });
  const push = { user_id: ben, chat_id: chatId, message_id: '9001', sender_id: anna, encrypted: true, preview: true, envelope, content_type: 'text' };
  return { push, benDevice, machine: benDevice.engines.machines[0] };
};

const depsFor = (overrides: Partial<PushTextDeps> = {}): PushTextDeps => ({
  locks: freeLocks(),
  session: async () => ({ sessionId: benSession, userId: benId }),
  decrypt: async () => { throw new Error('not used'); },
  pages: async () => [],
  ...overrides,
});

describe('push text in the service worker', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  it('decrypts with its own machine under the session lock when no page holds it', async () => {
    const { push, benDevice, machine } = await sealedPush('see you at 8');
    const locks = freeLocks();
    const decrypt = vi.fn((session, read) => decryptPushWith(createRoomCrypto(machine), session, read));
    const pages = vi.fn(async () => []);

    const text = await vi.waitFor(async () => {
      benDevice.runtime.requestSync();
      const result = await pushText(push, ben, depsFor({ locks, decrypt, pages }));
      expect(result).toBe('see you at 8');
      return result;
    }, { timeout: 15_000, interval: 50 });

    expect(text).toBe('see you at 8');
    expect(locks.names[0]).toBe(`e2ee-crypto:${benSession}`);
    expect(pages).not.toHaveBeenCalled();
  }, 60_000);

  it('asks the page when the page holds the lock, and opens no store', async () => {
    const decrypt = vi.fn();
    const page = { postMessage: vi.fn((_message: unknown, [port]: Transferable[]) => (port as MessagePort).postMessage({ text: 'from the page' })) };
    const push = { user_id: ben, chat_id: chatId, message_id: '9001', sender_id: anna, encrypted: true, preview: true, envelope: sealedRead };

    expect(await pushText(push, ben, depsFor({ locks: heldLocks, decrypt, pages: async () => [page] }))).toBe('from the page');
    expect(decrypt).not.toHaveBeenCalled();
    expect(page.postMessage).toHaveBeenCalledWith(
      { type: PUSH_DECRYPT_MESSAGE, push: expect.objectContaining({ chatId, messageId: '9001', senderId: anna }) }, [expect.any(MessagePort)],
    );
  });

  it('waits for its own lock when no page is open, so every push of a burst gets its text', async () => {
    let release!: () => void;
    const locks = heldByWorker(new Promise<void>((resolve) => { release = resolve; }));
    const decrypt = vi.fn(async () => 'second message');
    const pending = pushText(plainPush, plainPush.user_id, depsFor({ locks, decrypt }));

    await vi.waitFor(() => expect(locks.waits).toBe(1));
    expect(decrypt).not.toHaveBeenCalled();
    release();
    expect(await pending).toBe('second message');
  });

  it('gives up after 2 s when the lock stays held and no page is open', async () => {
    vi.useFakeTimers();
    const locks = heldByWorker(null);
    const decrypt = vi.fn();
    let settled: string | null | undefined;
    void pushText(plainPush, plainPush.user_id, depsFor({ locks, decrypt })).then((text) => { settled = text; });

    await vi.advanceTimersByTimeAsync(LOCK_WAIT_MS - 1);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBeNull();
    expect(decrypt).not.toHaveBeenCalled();
  });

  it('falls back after 2 s when the page does not answer', async () => {
    vi.useFakeTimers();
    const silent = { postMessage: vi.fn() };
    const read = { account: ben, chatId, messageId: '9001', senderId: anna, envelope: { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' } };
    let settled: string | null | undefined;
    void askPages([silent], read, PAGE_TIMEOUT_MS).then((text) => { settled = text; });

    expect(silent.postMessage).toHaveBeenCalledWith({ type: PUSH_DECRYPT_MESSAGE, push: read }, [expect.any(MessagePort)]);
    await vi.advanceTimersByTimeAsync(PAGE_TIMEOUT_MS - 1);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBeNull();
  });

  it('takes the first page that answers with text', async () => {
    const quiet = { postMessage: (_message: unknown, [port]: Transferable[]) => (port as MessagePort).postMessage({ text: null }) };
    const reader = { postMessage: (_message: unknown, [port]: Transferable[]) => (port as MessagePort).postMessage({ text: 'hello' }) };
    const read = { account: ben, chatId, messageId: '9001', senderId: anna, envelope: { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' } };

    expect(await askPages([quiet, reader], read, PAGE_TIMEOUT_MS)).toBe('hello');
    expect(await askPages([quiet], read, PAGE_TIMEOUT_MS)).toBeNull();
    expect(await askPages([], read, PAGE_TIMEOUT_MS)).toBeNull();
  });

  it('decrypts nothing without an envelope, with previews off, for another account or without ids', async () => {
    const session = vi.fn(async () => ({ sessionId: benSession, userId: benId }));
    const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };
    const base = { user_id: ben, chat_id: chatId, message_id: '9001', sender_id: anna, encrypted: true, preview: true, envelope };

    for (const push of [
      { ...base, envelope: undefined }, { ...base, preview: false }, { ...base, user_id: anna }, { ...base, message_id: '' },
      { ...base, encrypted: undefined },
    ]) expect(await pushText(push, ben, depsFor({ session }))).toBeNull();
    expect(session).not.toHaveBeenCalled();
  });

  it('gives no text when the room key is missing or decryption fails', async () => {
    const { push, machine } = await sealedPush('not yet');
    const waiting = { decrypt: vi.fn(async () => ({ kind: 'waiting' as const })) };

    expect(await pushText(push, ben, depsFor({ decrypt: (session, read) => decryptPushWith(waiting, session, read) }))).toBeNull();
    expect(await pushText(push, ben, depsFor({ decrypt: async () => { throw new Error('store busy'); } }))).toBeNull();
    expect(await pushText({ ...push, chat_id: '42' }, ben, depsFor({ decrypt: (session, read) => decryptPushWith(createRoomCrypto(machine), session, read) }))).toBeNull();
  }, 60_000);

  it('uses only the one session this account owns', async () => {
    const record = (id: string, owner?: string) => ({ id, userId: owner }) as SessionRecord;
    const records = (list: SessionRecord[]) => ({
      ids: async () => list.map((entry) => entry.id),
      get: async (id: string) => list.find((entry) => entry.id === id),
    });

    expect(await ownedSession(records([record('s1', benId), record('s2')]), ben)).toEqual({ sessionId: 's1', userId: benId });
    expect(await ownedSession(records([record('s1', userId)]), ben)).toBeNull();
    expect(await ownedSession(records([record('s1', benId), record('s2', benId)]), ben)).toBeNull();
    expect(await ownedSession(records([]), ben)).toBeNull();
  });
});

describe('push text of a decrypted message', () => {
  const decrypted = (content: Record<string, unknown>) => ({ kind: 'decrypted' as const, content, senderDevice: 'D', confirmed: true });

  it('shows the text of a text message and the question of a poll', () => {
    expect(decryptedPushText(decrypted({ msgtype: 'm.text', body: 'hello' }))).toBe('hello');
    expect(decryptedPushText(decrypted({ msgtype: 'io.messenger.poll', body: '📊 Lunch?', question: ' Lunch? ', options: ['Yes', 'No'] }))).toBe('📊 Lunch?');
  });

  it('shows nothing for media, an empty or oversized question, or a message it could not decrypt', () => {
    expect(decryptedPushText(decrypted({ msgtype: 'm.image', body: 'photo.jpg' }))).toBeNull();
    expect(decryptedPushText(decrypted({ msgtype: 'io.messenger.poll', body: '📊 ', question: '  ' }))).toBeNull();
    expect(decryptedPushText(decrypted({ msgtype: 'io.messenger.poll', body: '📊', question: 'x'.repeat(301) }))).toBeNull();
    expect(decryptedPushText({ kind: 'failed' })).toBeNull();
    expect(decryptedPushText({ kind: 'waiting' })).toBeNull();
  });
});
