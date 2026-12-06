import { describe, expect, it, vi } from 'vitest';
import { createPayloadEncryption, withEncryption } from './encryptedSend';

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'd' };
const encryptText = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/encryptedText', () => ({ encryptText }));

describe('encrypted sends', () => {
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
