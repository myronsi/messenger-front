import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '@/entities/message';
import type { Sticker } from '@/entities/sticker';
import { createStickerSender } from './stickerSender';

const post = vi.fn();
vi.mock('@/shared/api/client', () => ({ apiClient: { POST: (...args: unknown[]) => post(...args) } }));
vi.mock('@/shared/api/goSocket', () => ({ isGoApi: () => true }));
const remember = vi.hoisted(() => vi.fn());
vi.mock('@/entities/sticker', async (importOriginal) => ({ ...await importOriginal<object>(), rememberSealedSticker: remember }));

const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };
const image = { id: 'img', url: '/api/v2/attachments/img/content', kind: 'image', content_type: 'image/webp', filename: 'sticker.webp', size: 10 } as Sticker['image'];
const sticker: Sticker = { id: '7', pack_id: '3', pack_slug: 'ABCDEFGHJKLM', emoji: '🐱', is_animated: false, image };

const setup = (seal = vi.fn(async () => ({ encrypted: envelope, franking_commitment: 'commitment' }))) => {
  let messages: Message[] = [];
  const setMessages = vi.fn((update: Message[] | ((previous: Message[]) => Message[])) => {
    messages = typeof update === 'function' ? update(messages) : update;
  });
  const markMessageFailed = vi.fn();
  const sender = createStickerSender({
    chatId: '5', username: 'bob', senderId: () => '1', setMessages, markMessageFailed, seal: () => seal,
    takeReply: () => null, notSent: () => 'The sticker was not sent.', richNotSent: () => 'Not sent.',
  });
  return { sender, seal, markMessageFailed, messages: () => messages };
};

const sentBody = async () => {
  await vi.waitFor(() => expect(post).toHaveBeenCalled());
  return (post.mock.calls[0][1] as { body: Record<string, unknown> }).body;
};

describe('stickers, locations and contacts in an encrypted chat', () => {
  beforeEach(() => {
    remember.mockReset();
    post.mockReset().mockResolvedValue({ response: new Response(null, { status: 500 }), error: {} });
  });

  it('sends a sticker with its sticker id and pack only inside the envelope, and keeps it as a recent sticker on the device', async () => {
    const { sender, seal } = setup();

    sender.send(sticker);

    const body = await sentBody();
    expect(seal).toHaveBeenCalledWith('🐱', { msgtype: 'io.messenger.sticker', body: '🐱', sticker_id: '7', pack_id: '3', pack_slug: 'ABCDEFGHJKLM' });
    expect(body).toEqual({ type: 'sticker', encrypted: envelope, franking_commitment: 'commitment', client_temp_id: expect.any(String) });
    expect(remember).toHaveBeenCalledWith(sticker);
  });

  it('seals a sticker of a built-in pack with no slug', async () => {
    const { sender, seal } = setup();

    sender.send({ ...sticker, pack_slug: undefined });

    await sentBody();
    expect(seal).toHaveBeenCalledWith('🐱', expect.objectContaining({ sticker_id: '7', pack_id: '3', pack_slug: null }));
  });

  it('sends a location and a contact only inside the envelope', async () => {
    const { sender, seal } = setup();

    sender.sendRich({ type: 'location', location: { latitude: 48.1, longitude: 11.5, title: 'Home' } });
    const location = await sentBody();
    post.mockClear();
    sender.sendRich({ type: 'contact', contact: { user_id: '42' } });
    const contact = await sentBody();

    expect(location).toMatchObject({ type: 'text', encrypted: envelope, franking_commitment: 'commitment' });
    expect(contact).toMatchObject({ type: 'text', encrypted: envelope, franking_commitment: 'commitment' });
    expect(JSON.stringify([location, contact])).not.toMatch(/Home|48\.1|"42"|location|contact/);
    expect(seal).toHaveBeenCalledWith('📍 Home', expect.objectContaining({ msgtype: 'm.location', lat: 48.1, lon: 11.5, title: 'Home' }));
    expect(seal).toHaveBeenCalledWith('👤', { msgtype: 'io.messenger.contact', body: '👤', user_id: '42' });
  });

  it('marks the message as not sent when it cannot be encrypted', async () => {
    const { sender, markMessageFailed, messages } = setup(vi.fn(async () => { throw new Error('not ready'); }));

    sender.send(sticker);

    await vi.waitFor(() => expect(markMessageFailed).toHaveBeenCalledWith(messages()[0].id, 'The sticker was not sent.'));
    expect(post).not.toHaveBeenCalled();
  });
});
