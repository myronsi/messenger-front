import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SealedItem } from '@/shared/e2eeMedia/itemSealer';
import { IMPORT_HEADER_MSGTYPE } from '@/shared/lib/importHeader';
import type { AddImportMessagesRequest, ChatImport } from '../api/importTypes';
import { ImportRunError, runImport, type RunDeps, type RunOptions } from './runImport';
import { createSealedKeys, createSealer, IMPORT_BATCH_BYTES, sealedChat, sealedStartRequest, type SealContext, type Sealing } from './sealedImport';
import type { ParsedChat, ParsedMessage } from './types';

const mocks = vi.hoisted(() => ({ encryptText: vi.fn(), cipherSize: { current: 0 } }));

vi.mock('@/shared/lib/encryptedText', async (original) => ({ ...(await original<object>()), encryptText: mocks.encryptText }));

const at = '2019-03-12T14:05:00.000Z';
const KEY = /^[A-Za-z0-9_-]{22}$/;

const chatOf = (messages: Omit<ParsedMessage, 'index' | 'originalAt'>[]): ParsedChat => ({
  source: 'telegram', title: 'Trip', fileCount: 0, firstAt: at, lastAt: at,
  senders: [{ key: 'user1', name: 'Anna', messageCount: 2 }, { key: 'user2', name: 'Boris', messageCount: 1 }],
  messages: messages.map((message, index) => ({ index, originalAt: at, ...message })),
});

const trip = () => chatOf([
  { senderKey: 'user1', text: 'hi' },
  { senderKey: 'user2', text: 'hello', replyToIndex: 0 },
  { senderKey: null, text: '', notice: { code: 'groupCreated', detail: 'Trip' } },
  { senderKey: 'user1', text: 'look', attachment: { path: 'photos/p.jpg', name: 'p.jpg', kind: 'image', size: 10 } },
]);

const keysOf = (chat: ParsedChat) => createSealedKeys(chat, { user1: 'me' });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.cipherSize.current = 0;
  mocks.encryptText.mockImplementation(async ({ body }: { body: string }) => ({
    envelope: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: mocks.cipherSize.current ? 'c'.repeat(mocks.cipherSize.current) : `c-${body}`, session_id: 'S', sender_key: 'K', device_id: 'D' },
    frankingCommitment: `F-${body}`,
  }));
});

describe('sender keys of an encrypted import', () => {
  it('draws 16 random bytes per sender and import, never from the name', () => {
    const chat = trip();
    const first = keysOf(chat);
    const second = keysOf(chat);
    expect(Object.values(first.senders)).toEqual([expect.stringMatching(KEY), expect.stringMatching(KEY)]);
    expect(first.senders.user1).not.toBe(second.senders.user1);
    expect(Object.values(first.senders)).not.toContain('Anna');
    expect(first.header).toBe(first.senders.user1);
  });

  it('starts with opaque keys and no names, and adds the header to the importer', () => {
    const chat = trip();
    const keys = keysOf(chat);
    const request = sealedStartRequest(chat, { user1: 'me', user2: '42' }, keys);
    expect(request.message_count).toBe(5);
    expect(request.senders).toEqual([
      { key: keys.senders.user1, message_count: 3, me: true },
      { key: keys.senders.user2, message_count: 1, user_id: '42' },
    ]);
    expect(JSON.stringify(request)).not.toMatch(/Anna|Boris/);
  });

  it('adds an own sender for the header when no name is the importer', () => {
    const chat = trip();
    const keys = createSealedKeys(chat, {});
    const request = sealedStartRequest(chat, {}, keys);
    expect(keys.header).toMatch(KEY);
    expect(request.senders[request.senders.length - 1]).toEqual({ key: keys.header, message_count: 1, me: true });
  });
});

describe('the sealed plan', () => {
  it('puts the header with the names first and moves every message, reply and sender after it', () => {
    const chat = trip();
    const keys = keysOf(chat);
    const plan = sealedChat(chat, keys, 'Imported. People: Anna, Boris.');
    expect(plan.messages[0]).toMatchObject({ index: 0, senderKey: keys.header, text: 'Imported. People: Anna, Boris.' });
    expect(plan.messages[0].header).toEqual({ [keys.senders.user1]: 'Anna', [keys.senders.user2]: 'Boris' });
    expect(plan.messages.slice(1).map((message) => [message.index, message.senderKey, message.replyToIndex])).toEqual([
      [1, keys.senders.user1, undefined], [2, keys.senders.user2, 1], [3, keys.header, undefined], [4, keys.senders.user1, undefined],
    ]);
  });
});

const item: SealedItem = {
  kind: 'image', parts: ['thumb-1'],
  content: { msgtype: 'm.image', body: '', file: { url: 'att-1', key: {} as never, iv: 'iv', hashes: { sha256: 'h' }, v: 'v2' }, info: {} } as never,
};

const contextOf = (items: Record<string, SealedItem> = {}): SealContext => ({
  importId: '9', attachmentIds: new Map(Object.entries(items).map(([path, value]) => [path, value.content.file.url])), skipped: new Map(),
  noticeText: (notice) => `notice:${notice.code}`, items: new Map(Object.entries(items)),
});

describe('sealing a batch', () => {
  it('turns every message into an envelope with a franking commitment, the header and notices included', async () => {
    const chat = trip();
    const keys = keysOf(chat);
    const sealing: Sealing = { chatId: '7', memberIds: ['1', '2'], keys };
    const plan = sealedChat(chat, keys, 'People: Anna, Boris');
    const batch = await createSealer(sealing).batch(plan.messages, contextOf({ 'photos/p.jpg': item }));
    expect(batch).toHaveLength(5);
    batch.forEach((message) => {
      expect(message.encrypted?.ciphertext).toBeTruthy();
      expect(message.franking_commitment).toMatch(/^F-/);
      expect(message).not.toHaveProperty('content');
    });
    expect(batch.map((message) => message.type)).toEqual(['text', 'text', 'text', 'text', 'file']);
    expect(batch[4]).toMatchObject({ attachment_ids: ['att-1'], attachment_parts: ['thumb-1'], sender_key: keys.senders.user1 });
    expect(mocks.encryptText.mock.calls.every(([text]) => text.chatId === '7' && text.keepOwn === false)).toBe(true);
    const [header] = mocks.encryptText.mock.calls[0];
    expect(header.content).toEqual({
      msgtype: IMPORT_HEADER_MSGTYPE, body: 'People: Anna, Boris', import_id: '9', senders: { [keys.senders.user1]: 'Anna', [keys.senders.user2]: 'Boris' },
    });
    expect(mocks.encryptText.mock.calls[3][0].body).toBe('notice:groupCreated');
    expect(mocks.encryptText.mock.calls[4][0].content).toMatchObject({ msgtype: 'm.image', body: 'look' });
  });

  it('cuts a batch before 900 KB of envelopes and reuses what it sealed for the next one', async () => {
    const chat = chatOf(Array.from({ length: 5 }, () => ({ senderKey: 'user1', text: 'x' })));
    const sealer = createSealer({ chatId: '7', memberIds: ['1'], keys: keysOf(chat) });
    mocks.cipherSize.current = 400_000;
    const first = await sealer.batch(chat.messages, contextOf());
    expect(first).toHaveLength(2);
    expect(first.reduce((sum, message) => sum + message.encrypted!.ciphertext.length, 0)).toBeLessThanOrEqual(IMPORT_BATCH_BYTES);
    sealer.accepted(2);
    const second = await sealer.batch(chat.messages.slice(2), contextOf());
    expect(second.map((message) => message.index)).toEqual([2, 3]);
    expect(mocks.encryptText).toHaveBeenCalledTimes(5);
  });
});

const done: ChatImport = {
  id: '9', chat_id: '7', encrypted: true, source: 'telegram', state: 'done', message_count: 0, file_count: 0, created_at: at, finished_at: null,
  first_at: at, last_at: at, next_index: 0, imported_by: '1', senders: [],
};

const runWith = (addMessages: RunDeps['calls']['addMessages'], sealItem = vi.fn(async () => item)) => {
  const calls = { addMessages, finish: vi.fn(async () => ({ data: done })), get: vi.fn() } as unknown as RunDeps['calls'];
  const upload = vi.fn();
  const deps: RunDeps = { calls, upload, sealItem, readFile: vi.fn(async (path: string) => new File(['x'], path)), wait: vi.fn(async () => undefined) };
  return { deps, upload, sealItem };
};

const sealedOptions = (chat: ParsedChat): RunOptions => {
  const keys = keysOf(chat);
  return {
    importId: '9', chat: sealedChat(chat, keys, 'People'), fromIndex: 0, uploaded: { 'photos/p.jpg': 'plain-id' },
    sealing: { chatId: '7', memberIds: ['1', '2'], keys }, noticeText: (notice) => notice.code, onProgress: vi.fn(), onUploaded: vi.fn(),
  };
};

describe('runImport into an encrypted chat', () => {
  it('uploads the files encrypted with the import id and never reuses plain uploads', async () => {
    const batches: AddImportMessagesRequest[] = [];
    const { deps, upload, sealItem } = runWith(vi.fn(async (_id, body: AddImportMessagesRequest) => {
      batches.push(body);
      return { data: { next_index: body.from_index + body.messages.length } };
    }));
    await runImport(sealedOptions(trip()), deps);
    expect(upload).not.toHaveBeenCalled();
    expect(sealItem).toHaveBeenCalledWith(expect.any(File), false, expect.objectContaining({ importId: '9' }));
    expect(batches.flatMap((batch) => batch.messages).map((message) => message.franking_commitment)).toHaveLength(5);
    expect(batches[0].messages[4]).toMatchObject({ type: 'file', attachment_ids: ['att-1'] });
  });

  it('sends a smaller batch after 413 and stops with the refused messages after 422', async () => {
    const chat = chatOf(Array.from({ length: 4 }, () => ({ senderKey: 'user1', text: 'x' })));
    const sizes: number[] = [];
    const addMessages = vi.fn(async (_id, body: AddImportMessagesRequest) => {
      sizes.push(body.messages.length);
      if (sizes.length === 1) return { error: { status: 413, data: { code: 'payload_too_large' } } };
      return { error: { status: 422, data: { code: 'validation_failed' } } };
    });
    const { deps } = runWith(addMessages as never);
    const error = await runImport(sealedOptions(chat), deps).catch((caught: unknown) => caught);
    expect(sizes[0]).toBe(5);
    expect(sizes[1]).toBeLessThan(5);
    expect(error).toBeInstanceOf(ImportRunError);
    expect(error).toMatchObject({ code: 'refused', refused: { from: 1, to: Math.max(1, sizes[1] - 1) } });
  });
});
