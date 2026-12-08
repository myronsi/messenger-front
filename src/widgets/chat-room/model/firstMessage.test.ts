import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreateChatResponse } from '@/entities/chat';
import { EncryptionUnavailable } from '@/shared/lib/encryptedText';
import { sendFirstMessage } from './firstMessage';

const mocks = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn(), encryptText: vi.fn() }));

vi.mock('@/shared/api/client', () => ({ apiClient: { POST: mocks.post, GET: mocks.get } }));
vi.mock('@/shared/lib/encryptedText', () => ({
  encryptText: mocks.encryptText,
  EncryptionUnavailable: class EncryptionUnavailable extends Error {},
}));

const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'CIPHER', session_id: 'S', sender_key: 'K', device_id: 'D' };
const ok = (data: unknown = {}) => ({ data, response: new Response('{}', { status: 201 }) });
const conflict = (code: string) => ({ error: { status: 409, code }, response: new Response('{}', { status: 409 }) });
const failed = (status: number) => ({ error: { status }, response: new Response('{}', { status }) });
const message = { content: 'hello', clientTempId: 'tmp-1' };

const chat = (fields: Partial<CreateChatResponse> = {}): Promise<CreateChatResponse> => Promise.resolve({ message: '', chat_id: '42', user_id: '2', ...fields });
const request = (fields: Partial<CreateChatResponse> = {}): CreateChatResponse => ({ message: '', approval_required: true, request_id: '9', user_id: '2', ...fields });
const bodies = () => mocks.post.mock.calls.map(([, options]) => options.body);
const rtkConflict = (code: string) => Object.assign(new Error('conflict'), { status: 409, data: { code } });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.encryptText.mockResolvedValue({ envelope, frankingCommitment: 'COMMIT' });
});

describe('the first message of a new direct chat', () => {
  it('goes through the normal send path as plain text when the chat starts plain', async () => {
    mocks.post.mockResolvedValue(ok());
    const createWith = vi.fn();
    await expect(sendFirstMessage(chat(), true, message, { ownId: '1', createWith })).resolves.toBe('sent');
    expect(createWith).not.toHaveBeenCalled();
    expect(mocks.post).toHaveBeenCalledWith('/chats/{chat_id}/messages', expect.objectContaining({ params: { path: { chat_id: '42' } } }));
    expect(bodies()).toEqual([{ client_temp_id: 'tmp-1', type: 'text', content: 'hello' }]);
    expect(mocks.encryptText).not.toHaveBeenCalled();
  });

  it('goes as an envelope for both members when the chat starts encrypted', async () => {
    mocks.post.mockResolvedValue(ok());
    await sendFirstMessage(chat({ encrypted: true }), true, message, { ownId: '1', createWith: vi.fn() });
    expect(mocks.encryptText).toHaveBeenCalledWith({ chatId: '42', memberIds: ['1', '2'], body: 'hello' });
    expect(bodies()).toEqual([{ client_temp_id: 'tmp-1', type: 'text', encrypted: envelope, franking_commitment: 'COMMIT' }]);
  });

  it('encrypts Saved Messages for the user alone', async () => {
    mocks.post.mockResolvedValue(ok());
    await sendFirstMessage(chat({ encrypted: true, user_id: '1' }), true, message, { ownId: '1', createWith: vi.fn() });
    expect(mocks.encryptText).toHaveBeenCalledWith(expect.objectContaining({ memberIds: ['1'] }));
  });

  it.each([
    ['chat_encrypted', false, '2026-12-06T10:00:00Z', { encrypted: envelope, franking_commitment: 'COMMIT' }],
    ['chat_not_encrypted', true, null, { content: 'hello' }],
  ])('reads the chat again after 409 %s and sends once more in the right form with the same id', async (code, startsEncrypted, since, form) => {
    mocks.post.mockResolvedValueOnce(conflict(code)).mockResolvedValueOnce(ok());
    mocks.get.mockResolvedValue(ok({ id: '42', encrypted_since: since }));
    await expect(sendFirstMessage(chat({ encrypted: startsEncrypted }), true, message, { ownId: '1', createWith: vi.fn() })).resolves.toBe('sent');
    expect(mocks.get).toHaveBeenCalledWith('/chats/{chat_id}', { params: { path: { chat_id: '42' } } });
    expect(mocks.post).toHaveBeenCalledTimes(2);
    expect(bodies()[1]).toEqual({ client_temp_id: 'tmp-1', type: 'text', ...form });
  });

  it('reports the fallback to plain text only when the server says an encrypted chat is not encrypted', async () => {
    const onPlainFallback = vi.fn();
    mocks.post.mockResolvedValueOnce(conflict('chat_not_encrypted')).mockResolvedValueOnce(ok());
    mocks.get.mockResolvedValue(ok({ id: '42', encrypted_since: null }));
    await sendFirstMessage(chat({ encrypted: true }), true, message, { ownId: '1', createWith: vi.fn(), onPlainFallback });
    expect(onPlainFallback).toHaveBeenCalledOnce();
    expect(bodies()[1]).toEqual({ client_temp_id: 'tmp-1', type: 'text', content: 'hello' });

    onPlainFallback.mockClear();
    mocks.post.mockResolvedValueOnce(conflict('chat_encrypted')).mockResolvedValueOnce(ok());
    mocks.get.mockResolvedValue(ok({ id: '42', encrypted_since: '2026-12-07T10:00:00Z' }));
    await sendFirstMessage(chat(), true, message, { ownId: '1', createWith: vi.fn(), onPlainFallback });
    expect(onPlainFallback).not.toHaveBeenCalled();
  });

  it('gives up after one resend instead of looping, so the message shows as failed', async () => {
    mocks.post.mockResolvedValue(conflict('chat_encrypted'));
    mocks.get.mockResolvedValue(ok({ id: '42', encrypted_since: null }));
    await expect(sendFirstMessage(chat(), true, message, { ownId: '1', createWith: vi.fn() })).rejects.toMatchObject({ status: 409 });
    expect(mocks.post).toHaveBeenCalledOnce();
  });

  it('fails with EncryptionUnavailable when this device cannot encrypt', async () => {
    mocks.encryptText.mockRejectedValue(new Error('runtime not ready'));
    await expect(sendFirstMessage(chat({ encrypted: true }), true, message, { ownId: '1', createWith: vi.fn() }))
      .rejects.toBeInstanceOf(EncryptionUnavailable);
    expect(mocks.post).not.toHaveBeenCalled();
  });
});

describe('the first message of a request', () => {
  it('encrypts for the reserved chat id and sends it as initial_encrypted between set-up people', async () => {
    const createWith = vi.fn().mockResolvedValue(request({ reserved_chat_id: '77' }));
    const outcome = await sendFirstMessage(Promise.resolve(request({ reserved_chat_id: '77' })), true, message, { ownId: '1', createWith });
    expect(outcome).toBe('request');
    expect(mocks.encryptText).toHaveBeenCalledWith({ chatId: '77', memberIds: ['1', '2'], body: 'hello' });
    expect(createWith).toHaveBeenCalledWith({ initial_encrypted: { encrypted: envelope, franking_commitment: 'COMMIT' } });
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it('sends a plain initial_message when the request reserved no chat id', async () => {
    const createWith = vi.fn().mockResolvedValue(request());
    await expect(sendFirstMessage(Promise.resolve(request()), true, message, { ownId: '1', createWith })).resolves.toBe('request');
    expect(createWith).toHaveBeenCalledWith({ initial_message: 'hello' });
    expect(mocks.encryptText).not.toHaveBeenCalled();
  });

  it('asks again after a 409 and attaches the message once in the form the pair needs now', async () => {
    const createWith = vi.fn()
      .mockRejectedValueOnce(rtkConflict('chat_encrypted'))
      .mockResolvedValueOnce(request({ reserved_chat_id: '78' }))
      .mockResolvedValueOnce(request({ reserved_chat_id: '78' }));
    await expect(sendFirstMessage(Promise.resolve(request()), true, message, { ownId: '1', createWith })).resolves.toBe('request');
    expect(createWith.mock.calls.map(([field]) => field)).toEqual([
      { initial_message: 'hello' }, {}, { initial_encrypted: { encrypted: envelope, franking_commitment: 'COMMIT' } },
    ]);
  });

  it('reports the fallback when a request meant to be encrypted can only take a plain first message', async () => {
    const onPlainFallback = vi.fn();
    const createWith = vi.fn()
      .mockRejectedValueOnce(rtkConflict('chat_not_encrypted'))
      .mockResolvedValueOnce(request())
      .mockResolvedValueOnce(request());
    await expect(sendFirstMessage(Promise.resolve(request({ reserved_chat_id: '77' })), true, message, { ownId: '1', createWith, onPlainFallback }))
      .resolves.toBe('request');
    expect(createWith).toHaveBeenLastCalledWith({ initial_message: 'hello' });
    expect(onPlainFallback).toHaveBeenCalledOnce();
  });

  it('sends through the chat when the other person opened it meanwhile', async () => {
    const createWith = vi.fn().mockResolvedValue({ message: '', chat_id: '42', user_id: '2', encrypted: true });
    mocks.post.mockResolvedValue(ok());
    await expect(sendFirstMessage(Promise.resolve(request({ reserved_chat_id: '42' })), true, message, { ownId: '1', createWith })).resolves.toBe('sent');
    expect(bodies()).toEqual([{ client_temp_id: 'tmp-1', type: 'text', encrypted: envelope, franking_commitment: 'COMMIT' }]);
  });

  it('does not attach anything when a message already waits, or for a later message of the same tick', async () => {
    const createWith = vi.fn();
    await expect(sendFirstMessage(Promise.resolve(request({ already_pending: true })), true, message, { ownId: '1', createWith })).resolves.toBe('already-pending');
    await expect(sendFirstMessage(Promise.resolve(request()), false, message, { ownId: '1', createWith })).resolves.toBe('waiting');
    expect(createWith).not.toHaveBeenCalled();
  });
});

describe('a first message that hits a server or network error', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const send = async (encrypted: boolean) => {
    const sending = sendFirstMessage(chat({ encrypted }), true, message, { ownId: '1', createWith: vi.fn() });
    const settled = sending.then(() => 'sent', (error: unknown) => error);
    await vi.runAllTimersAsync();
    return settled;
  };

  it('is sent again with the same id and the same envelope after a 5xx, so the server can finish the stored message', async () => {
    mocks.post.mockResolvedValueOnce(failed(503)).mockResolvedValueOnce(ok());
    await expect(send(true)).resolves.toBe('sent');
    expect(mocks.encryptText).toHaveBeenCalledOnce();
    expect(bodies()).toEqual([
      { client_temp_id: 'tmp-1', type: 'text', encrypted: envelope, franking_commitment: 'COMMIT' },
      { client_temp_id: 'tmp-1', type: 'text', encrypted: envelope, franking_commitment: 'COMMIT' },
    ]);
  });

  it('is sent again after a network error', async () => {
    mocks.post.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(ok());
    await expect(send(false)).resolves.toBe('sent');
    expect(bodies()).toEqual([{ client_temp_id: 'tmp-1', type: 'text', content: 'hello' }, { client_temp_id: 'tmp-1', type: 'text', content: 'hello' }]);
  });

  it('is not sent again after a refusal', async () => {
    mocks.post.mockResolvedValue(failed(403));
    await expect(send(false)).resolves.toMatchObject({ status: 403 });
    expect(mocks.post).toHaveBeenCalledOnce();
  });

  it('gives up after three tries and reports the last error', async () => {
    mocks.post.mockResolvedValue(failed(502));
    await expect(send(false)).resolves.toMatchObject({ status: 502 });
    expect(mocks.post).toHaveBeenCalledTimes(3);
  });
});
