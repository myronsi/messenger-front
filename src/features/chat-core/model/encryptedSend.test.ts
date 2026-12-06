import { describe, expect, it, vi } from 'vitest';
import { createPayloadEncryption, encryptingSocket, withEncryption } from './encryptedSend';

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'd' };
const encryptText = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/encryptedText', async (original) => ({ ...(await original<object>()), encryptText }));

describe('encrypted sends', () => {
  it('seals a reaction with its franking commitment before it leaves, and sends nothing when it cannot', async () => {
    encryptText.mockResolvedValueOnce({ envelope, frankingCommitment: 'commitment' });
    const socket = { readyState: WebSocket.OPEN, send: vi.fn(), close: vi.fn() };
    const failed = vi.fn();
    const sealed = encryptingSocket(() => socket, createPayloadEncryption({ chatId: '7', members: [{ id: '1' }, { id: '2' }] }), failed);

    sealed.send(JSON.stringify({ type: 'reaction_add', message_id: 'm1', reaction: '👍' }));

    await vi.waitFor(() => expect(socket.send).toHaveBeenCalled());
    const sent = socket.send.mock.calls[0][0] as string;
    expect(JSON.parse(sent)).toEqual({ type: 'reaction_add', message_id: 'm1', encrypted: envelope, franking_commitment: 'commitment' });
    expect(sent).not.toContain('👍');
    expect(encryptText).toHaveBeenCalledWith(expect.objectContaining({
      chatId: '7', memberIds: ['1', '2'], body: '👍', content: { msgtype: 'io.messenger.reaction', body: '👍', emoji: '👍' },
    }));

    encryptText.mockRejectedValueOnce(new Error('not ready'));
    sealed.send(JSON.stringify({ type: 'reaction_add', message_id: 'm1', reaction: '❤️' }));
    await vi.waitFor(() => expect(failed).toHaveBeenCalled());
    sealed.send(JSON.stringify({ type: 'reaction_remove', message_id: 'm1', reaction_id: '9' }));
    expect(socket.send).toHaveBeenCalledTimes(2);
    expect(JSON.parse(socket.send.mock.calls[1][0] as string)).toEqual({ type: 'reaction_remove', message_id: 'm1', reaction_id: '9' });
  });

  it('replaces the text with an envelope and its franking commitment, and names the mentioned member', async () => {
    encryptText.mockResolvedValue({ envelope, frankingCommitment: 'commitment' });
    const encrypt = createPayloadEncryption({ chatId: 'chat-1', members: [{ id: 'ben-id', username: 'Ben' }] });

    const sent = await encrypt({ type: 'message', content: 'hi @ben', reply_to: 'm0', client_temp_id: -1 });

    expect(encryptText).toHaveBeenCalledWith({ chatId: 'chat-1', memberIds: ['ben-id'], body: 'hi @ben' });
    expect(sent).toEqual({ type: 'message', encrypted: envelope, franking_commitment: 'commitment', mentions: ['ben-id'], reply_to: 'm0', client_temp_id: -1 });
    await expect(encrypt({ type: 'edit', message_id: 'm1', content: 'plain' }))
      .resolves.toEqual({ type: 'edit', message_id: 'm1', encrypted: envelope, franking_commitment: 'commitment' });
  });

  it('delivers other events as they are and marks a send that could not be encrypted', async () => {
    const deliver = vi.fn();
    const failed = vi.fn();
    const send = withEncryption(deliver, async () => { throw new Error('not ready'); }, failed);

    send({ type: 'reaction_add', message_id: 'm1', reaction: '👍' });
    send({ type: 'message', content: 'secret', client_temp_id: -7 });

    expect(deliver).toHaveBeenCalledWith({ type: 'reaction_add', message_id: 'm1', reaction: '👍' });
    await vi.waitFor(() => expect(failed).toHaveBeenCalledWith(-7));
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it('sends nothing in plain text once a chat is encrypted', async () => {
    encryptText.mockResolvedValue({ envelope, frankingCommitment: 'commitment' });
    const deliver = vi.fn();
    const send = withEncryption(deliver, createPayloadEncryption({ chatId: 'chat-1', members: [{ id: 'ben-id' }] }), vi.fn());

    send({ type: 'message', content: 'secret', client_temp_id: -2 });

    await vi.waitFor(() => expect(deliver).toHaveBeenCalled());
    expect(JSON.stringify(deliver.mock.calls)).not.toContain('secret');
  });

  it('edits the caption of a photo by sending its whole content again, never the file key in plain', async () => {
    encryptText.mockResolvedValue({ envelope, frankingCommitment: 'commitment' });
    const media = { msgtype: 'm.image', body: 'old', file: { url: 'a1', key: { k: 'secret-file-key' } }, info: { mimetype: 'image/webp', size: 3 } };
    const encrypt = createPayloadEncryption({ chatId: 'chat-1', members: [{ id: 'ben-id' }] });

    const sent = await encrypt({ type: 'edit', message_id: 'm1', content: 'new caption', media_content: media });

    expect(encryptText).toHaveBeenLastCalledWith({ chatId: 'chat-1', memberIds: ['ben-id'], body: 'new caption', content: { ...media, body: 'new caption' } });
    expect(sent).toEqual({ type: 'edit', message_id: 'm1', encrypted: envelope, franking_commitment: 'commitment' });
    const deliver = vi.fn();
    const failed = vi.fn();
    withEncryption(deliver, undefined, failed)({ type: 'edit', message_id: 'm1', content: 'x', media_content: media });
    expect(deliver).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledWith('m1');
  });
});

describe('encrypted polls', () => {
  it('seals the poll into the envelope and sends only the cleartext the server needs', async () => {
    encryptText.mockReset();
    encryptText.mockResolvedValue({ envelope, frankingCommitment: 'commitment' });
    const encrypt = createPayloadEncryption({ chatId: 'chat-1', members: [{ id: 'ben-id' }] });

    const sent = await encrypt.poll!({ question: 'Lunch?', options: ['Pizza', 'Soup'], multiple_answers: false, anonymous: true, close_at: '2026-12-07T10:00:00Z' });

    type Sealed = { chatId: string; memberIds: string[]; body: string; content: Record<string, unknown> };
    const [{ chatId, memberIds, body, content }] = encryptText.mock.calls[0] as [Sealed];
    expect({ chatId, memberIds, body }).toEqual({ chatId: 'chat-1', memberIds: ['ben-id'], body: '📊 Lunch?' });
    expect(content).toMatchObject({ msgtype: 'io.messenger.poll', question: 'Lunch?', options: ['Pizza', 'Soup'], anonymous: true, quiz: false });
    expect(content.poll_key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sent).toEqual({
      type: 'poll', encrypted: envelope, franking_commitment: 'commitment', sealed_poll: { anonymous: true, quiz: false, close_at: '2026-12-07T10:00:00Z' },
    });
    expect(JSON.stringify(sent)).not.toContain('Lunch');
  });
});
