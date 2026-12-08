import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '@/entities/message';
import type { MediaContent } from '@/shared/e2eeMedia/content';
import type { EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';
import { POLL_MSGTYPE } from '@/shared/e2eePolls';
import { forwardRequestIds, type AppForwardDeps, type ForwardChat, type ForwardRequestIds, type ForwardSource } from './appForward';
import { forwardToTargets, type TargetState } from './forwardTargets';

const SENDER_ID = 'sender-77';
const SENDER = 'mallory';

const fileOf = (url: string): EncryptedFile => ({
  url, iv: 'iv', hashes: { sha256: 'hash' }, v: 'v2', key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: `key-${url}` },
});

const photo: MediaContent = {
  msgtype: 'm.image', body: 'look', file: fileOf('att-1'),
  info: { mimetype: 'image/jpeg', size: 10, thumbnail_file: fileOf('att-1-thumb'), 'io.messenger.filename': 'cat.jpg' },
};

const plainMessage = (content: Message['content'], extra: Partial<Message> = {}) => ({
  id: '42', chat_id: '10', sender_id: SENDER_ID, sender: SENDER, content, timestamp: '', type: 'message', read_by: [], ...extra,
}) as unknown as Message;

const encryptedMessage = () => plainMessage('', { encrypted: { session_id: 's', ciphertext: 'c' } } as unknown as Partial<Message>);

const plainTarget: ForwardChat = { id: '20', encrypted: false, memberIds: [] };
const sealedTarget: ForwardChat = { id: '30', encrypted: true, memberIds: ['300'] };

const makeDeps = (read: Awaited<ReturnType<AppForwardDeps['read']>> = null) => {
  const deps = {
    read: vi.fn(async () => read),
    encrypt: vi.fn(async (_chatId: string, _members: string[], body: string, content?: Record<string, unknown>) => ({
      envelope: { session_id: 'out', ciphertext: JSON.stringify({ body, content }) } as never, frankingCommitment: 'commit',
    })),
    sealPoll: vi.fn(),
    attachmentUrl: vi.fn((_source: ForwardSource, id: string) => `https://files/${id}`),
    plainBlob: vi.fn(async () => new Blob(['plain'], { type: 'image/jpeg' })),
    decryptedBlob: vi.fn(async () => new Blob(['decrypted'], { type: 'image/jpeg' })),
    uploadPlain: vi.fn(async () => 'plain-upload'),
    uploadEncrypted: vi.fn(async () => ({ kind: 'image' as const, content: { ...photo, file: fileOf('sealed-upload') }, parts: ['sealed-thumb'] })),
    send: vi.fn(async (_chatId: string, _request: unknown): Promise<void> => undefined),
  };
  return deps;
};

const runWith = async (
  message: Message, targets: ForwardChat[], deps: ReturnType<typeof makeDeps>,
  serverForward = vi.fn(async () => ({ failed: [] as { chat_id: string }[] })), signalOf: (id: unknown) => AbortSignal | undefined = () => undefined,
  requestIds: ForwardRequestIds = forwardRequestIds(() => 'n0'),
) => {
  const states = new Map<string, TargetState>();
  await forwardToTargets({
    source: { chatId: '10', message }, targets, deps: deps as unknown as AppForwardDeps, requestIds, serverForward, signalOf,
    onState: (id, state) => states.set(String(id), state),
  });
  return { states, serverForward };
};

const sentTo = (deps: ReturnType<typeof makeDeps>, chatId: string) => (deps.send.mock.calls as unknown[][])
  .filter(([id]) => id === chatId).map(([, request]) => request as Record<string, unknown>);

const noUploads = (deps: ReturnType<typeof makeDeps>) => {
  expect(deps.uploadPlain).not.toHaveBeenCalled();
  expect(deps.uploadEncrypted).not.toHaveBeenCalled();
  expect(deps.plainBlob).not.toHaveBeenCalled();
  expect(deps.decryptedBlob).not.toHaveBeenCalled();
};

describe('forward directions', () => {
  let deps: ReturnType<typeof makeDeps>;
  beforeEach(() => { deps = makeDeps(); });

  it('copies plain text to a plain chat on the server', async () => {
    const { states, serverForward } = await runWith(plainMessage('hi'), [plainTarget], deps);
    expect(serverForward).toHaveBeenCalledWith('42', ['20']);
    expect(deps.send).not.toHaveBeenCalled();
    expect(states.get('20')).toEqual({ status: 'done' });
  });

  it('copies a plain file to a plain chat on the server', async () => {
    const file = { attachment_id: 'p1', file_url: '/f/p1', file_name: 'a.jpg', file_type: 'image/jpeg', file_size: 5 };
    const { serverForward } = await runWith(plainMessage(file as never), [plainTarget], deps);
    expect(serverForward).toHaveBeenCalledWith('42', ['20']);
    noUploads(deps);
  });

  it('encrypts plain text for an encrypted chat with a commitment over the text and the source as forwarded_from', async () => {
    const { states } = await runWith(plainMessage('hi'), [sealedTarget], deps);
    expect(deps.encrypt).toHaveBeenCalledWith('30', ['300'], 'hi', undefined);
    const [request] = sentTo(deps, '30');
    expect(request).toMatchObject({
      type: 'text', franking_commitment: 'commit', client_temp_id: 'fwd-42-30-n0', forwarded_from: { chat_id: '10', message_id: '42' },
    });
    expect(request.content).toBeUndefined();
    expect(states.get('30')).toEqual({ status: 'done' });
  });

  it('downloads, encrypts and uploads a plain file for an encrypted chat', async () => {
    const file = { attachment_id: 'p1', file_url: '/f/p1', file_name: 'a.jpg', file_type: 'image/jpeg', file_size: 5, caption: 'see' };
    await runWith(plainMessage(file as never), [sealedTarget], deps);
    expect(deps.plainBlob).toHaveBeenCalledWith('/f/p1', undefined);
    expect(deps.uploadEncrypted).toHaveBeenCalledTimes(1);
    expect(sentTo(deps, '30')[0]).toMatchObject({
      type: 'file', attachment_id: 'sealed-upload', attachment_parts: ['sealed-thumb'], franking_commitment: 'commit',
      forwarded_from: { chat_id: '10', message_id: '42' },
    });
  });

  it('downloads a plain file once for several encrypted chats and uploads it for each, since an encrypted upload belongs to one chat', async () => {
    const file = { attachment_id: 'p1', file_url: '/f/p1', file_name: 'a.jpg', file_type: 'image/jpeg', file_size: 5, caption: 'see' };
    await runWith(plainMessage(file as never), [sealedTarget, { id: '31', encrypted: true, memberIds: ['301'] }], deps);
    expect(deps.plainBlob).toHaveBeenCalledTimes(1);
    expect(deps.uploadEncrypted).toHaveBeenCalledTimes(2);
    expect(sentTo(deps, '30')).toHaveLength(1);
    expect(sentTo(deps, '31')).toHaveLength(1);
  });

  it('downloads again for the next chat when the first download failed', async () => {
    const file = { attachment_id: 'p1', file_url: '/f/p1', file_name: 'a.jpg', file_type: 'image/jpeg', file_size: 5, caption: 'see' };
    deps.plainBlob.mockRejectedValueOnce(new TypeError('offline'));
    const { states } = await runWith(plainMessage(file as never), [sealedTarget, { id: '31', encrypted: true, memberIds: ['301'] }], deps);
    expect(states.get('30')).toEqual({ status: 'failed', reason: 'failed' });
    expect(states.get('31')).toEqual({ status: 'done' });
    expect(deps.plainBlob).toHaveBeenCalledTimes(2);
  });

  it('decrypts encrypted text and sends it plain, without forwarded_from', async () => {
    deps = makeDeps({ body: 'secret' });
    await runWith(encryptedMessage(), [plainTarget], deps);
    const [request] = sentTo(deps, '20');
    expect(request).toEqual({ client_temp_id: 'fwd-42-20-n0', type: 'text', content: 'secret' });
  });

  it('decrypts an encrypted file and uploads it plain', async () => {
    deps = makeDeps({ body: 'look', content: { ...photo } });
    await runWith(encryptedMessage(), [plainTarget], deps);
    expect(deps.decryptedBlob).toHaveBeenCalledWith('https://files/att-1', photo.file, 'image/jpeg');
    expect(deps.uploadPlain).toHaveBeenCalledWith(expect.any(Blob), expect.objectContaining({ kind: 'image', name: 'cat.jpg' }));
    expect(sentTo(deps, '20')[0]).toMatchObject({ type: 'file', attachment_id: 'plain-upload', content: 'look' });
  });

  it('re-encrypts encrypted text for another encrypted chat', async () => {
    deps = makeDeps({ body: 'secret' });
    await runWith(encryptedMessage(), [sealedTarget], deps);
    expect(deps.encrypt).toHaveBeenCalledWith('30', ['300'], 'secret', undefined);
    expect(sentTo(deps, '30')[0]).toMatchObject({ forwarded_from: { chat_id: '10', message_id: '42' }, franking_commitment: 'commit' });
  });

  it('relinks the same encrypted files without any upload between encrypted chats', async () => {
    deps = makeDeps({ body: 'look', content: { ...photo } });
    await runWith(encryptedMessage(), [sealedTarget], deps);
    noUploads(deps);
    const [, , , content] = deps.encrypt.mock.calls[0];
    expect((content as unknown as MediaContent).file.key.k).toBe('key-att-1');
    expect(sentTo(deps, '30')[0]).toMatchObject({
      type: 'file', attachment_id: 'att-1', attachment_parts: ['att-1-thumb'], franking_commitment: 'commit',
    });
  });

  it('never puts the original sender into the new envelope or request', async () => {
    deps = makeDeps({ body: 'secret' });
    await runWith(encryptedMessage(), [sealedTarget], deps);
    await runWith(plainMessage('hi'), [sealedTarget], deps);
    for (const request of sentTo(deps, '30')) {
      expect(JSON.stringify(request)).not.toContain(SENDER_ID);
      expect(JSON.stringify(request)).not.toContain(SENDER);
    }
  });

  it('turns an encrypted poll into a new plain poll without votes', async () => {
    deps = makeDeps({
      body: 'Lunch?',
      content: {
        msgtype: POLL_MSGTYPE, body: 'Lunch?', question: 'Lunch?', options: ['Pizza', 'Soup'], multiple_answers: false, anonymous: true,
        quiz: false, poll_key: 'a'.repeat(43),
      },
    });
    await runWith(encryptedMessage(), [plainTarget], deps);
    expect(sentTo(deps, '20')[0]).toEqual({
      client_temp_id: 'fwd-42-20-n0', type: 'poll', poll: { question: 'Lunch?', options: ['Pizza', 'Soup'], multiple_answers: false, anonymous: true },
    });
  });

  it('encrypts for the current members of an encrypted group', async () => {
    deps = makeDeps({ body: 'secret' });
    const groupMembers = vi.fn(async () => ['1', '2', '3']);
    await runWith(encryptedMessage(), [{ id: '40', encrypted: true, memberIds: [], group: true }], { ...deps, groupMembers } as never);
    expect(groupMembers).toHaveBeenCalledWith('40');
    expect(deps.encrypt).toHaveBeenCalledWith('40', ['1', '2', '3'], 'secret', undefined);
    expect(sentTo(deps, '40')[0]).toMatchObject({ forwarded_from: { chat_id: '10', message_id: '42' }, franking_commitment: 'commit' });
  });

  it('marks every app target unreadable when the source cannot be decrypted', async () => {
    const { states } = await runWith(encryptedMessage(), [plainTarget, sealedTarget], deps);
    expect(states.get('20')).toEqual({ status: 'failed', reason: 'unreadable' });
    expect(states.get('30')).toEqual({ status: 'failed', reason: 'unreadable' });
    expect(deps.send).not.toHaveBeenCalled();
  });
});

describe('failures per target', () => {
  const targets: ForwardChat[] = [
    { id: '31', encrypted: true, memberIds: ['1'] }, { id: '32', encrypted: true, memberIds: ['2'] }, { id: '33', encrypted: true, memberIds: ['3'] },
  ];

  it('keeps sending to the others when one target fails, and the retry sends only that one with the same request id', async () => {
    const deps = makeDeps();
    let next = 0;
    const requestIds = forwardRequestIds(() => `n${next += 1}`);
    deps.send.mockImplementation(async (chatId: string) => {
      if (chatId === '32') throw { status: 429 };
    });
    const first = await runWith(plainMessage('hi'), targets, deps, undefined, undefined, requestIds);
    expect(sentTo(deps, '32')[0].client_temp_id).toBe('fwd-42-32-n2');
    expect(first.states.get('31')).toEqual({ status: 'done' });
    expect(first.states.get('32')).toEqual({ status: 'failed', reason: 'limited' });
    expect(first.states.get('33')).toEqual({ status: 'done' });

    deps.send.mockReset().mockResolvedValue(undefined);
    await runWith(plainMessage('hi'), [targets[1]], deps, undefined, undefined, requestIds);
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(sentTo(deps, '32')[0].client_temp_id).toBe('fwd-42-32-n2');
  });

  it('gives a deliberate second forward to the same chat a new request id, so the server does not drop it as a repeat', async () => {
    const deps = makeDeps();
    let next = 0;
    const requestIds = forwardRequestIds(() => `n${next += 1}`);
    await runWith(plainMessage('hi'), [targets[0]], deps, undefined, undefined, requestIds);
    await runWith(plainMessage('hi'), [targets[0]], deps, undefined, undefined, requestIds);
    expect(sentTo(deps, '31').map((request) => request.client_temp_id)).toEqual(['fwd-42-31-n1', 'fwd-42-31-n2']);
  });

  it('draws a random request id that fits the 64 characters the server takes', () => {
    const id = forwardRequestIds().of('7217400317439950848', '7217400317439950849');
    expect(id).toMatch(/^fwd-7217400317439950848-7217400317439950849-[0-9a-f]{8}$/);
    expect(id.length).toBeLessThanOrEqual(64);
  });

  it('names refused targets from the server copy', async () => {
    const deps = makeDeps();
    const serverForward = vi.fn(async () => ({ failed: [{ chat_id: '21' }] }));
    const { states } = await runWith(plainMessage('hi'), [plainTarget, { id: '21', encrypted: false, memberIds: [] }], deps, serverForward);
    expect(states.get('20')).toEqual({ status: 'done' });
    expect(states.get('21')).toEqual({ status: 'failed', reason: 'refused' });
  });

  it('stops a cancelled target and still sends the others', async () => {
    const deps = makeDeps();
    const cancelled = new AbortController();
    cancelled.abort();
    const { states } = await runWith(plainMessage('hi'), targets.slice(0, 2), deps, undefined,
      (id) => (id === '31' ? cancelled.signal : undefined));
    expect(states.get('31')).toEqual({ status: 'failed', reason: 'cancelled' });
    expect(states.get('32')).toEqual({ status: 'done' });
    expect(sentTo(deps, '31')).toEqual([]);
  });
});
