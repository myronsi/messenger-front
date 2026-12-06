import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Message } from './types';

const get = vi.hoisted(() => vi.fn());
const texts = vi.hoisted(() => new Map<string, string>());
vi.mock('@/shared/api/client', () => ({ apiClient: { GET: get } }));
vi.mock('@/shared/lib/encryptedText', () => ({
  useEncryptedTextVersion: () => 0,
  envelopeText: (read: { envelope: { ciphertext: string } }) => {
    const emoji = texts.get(read.envelope.ciphertext);
    return emoji ? { kind: 'text', text: emoji, confirmed: true, content: { msgtype: 'io.messenger.reaction', body: emoji, emoji } } : { kind: 'reading' };
  },
}));

const { loadAllReactions, reactionsOf, resetSealedReactions } = await import('./encryptedReactions');
const { toggleReaction } = await import('./reactionToggle');

const row = (index: number, userId = '1', emoji = `e${index}`) => {
  texts.set(`c${index}`, emoji);
  return {
    reaction_id: String(index), user_id: userId, created_at: '2026-12-06T10:00:00Z',
    encrypted: { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: `c${index}`, session_id: 's', sender_key: 'k', device_id: 'D' },
  };
};

const message = (rows: ReturnType<typeof row>[], total = rows.length) => ({
  id: 'm1', chat_id: '7', reactions: [], encrypted_reactions: rows, reaction_total: total,
}) as unknown as Message;

const socket = () => ({ readyState: WebSocket.OPEN, send: vi.fn(), close: vi.fn() });

describe('encrypted reactions on the device', () => {
  afterEach(() => {
    get.mockReset();
    texts.clear();
    resetSealedReactions();
  });

  it('refuses a 21st own reaction without sending it, and still allows removing one', () => {
    const full = message(Array.from({ length: 20 }, (_, index) => row(index + 1)));
    const sent = socket();

    expect(toggleReaction(sent, full, '1', '🎉')).toBe('limit');
    expect(sent.send).not.toHaveBeenCalled();
    expect(toggleReaction(sent, full, '1', 'e3')).toBe('removed');
    expect(JSON.parse(sent.send.mock.calls[0][0] as string)).toEqual({ type: 'reaction_remove', message_id: 'm1', reaction_id: '3' });
    expect(toggleReaction(sent, message(Array.from({ length: 19 }, (_, index) => row(index + 1))), '1', '🎉')).toBe('added');
  });

  it('loads the reactions past the first 50 page by page when they are opened', async () => {
    const first = Array.from({ length: 50 }, (_, index) => row(index + 1, String(index + 1), '👍'));
    const rest = Array.from({ length: 70 }, (_, index) => row(index + 51, String(index + 51), '❤️'));
    get.mockResolvedValueOnce({ data: { items: [...first, ...rest.slice(0, 50)], next_cursor: 'p2' } })
      .mockResolvedValueOnce({ data: { items: rest.slice(50), next_cursor: null } });
    const target = message(first, 120);

    expect(reactionsOf(target)).toHaveLength(50);
    await loadAllReactions(target);

    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[0][1]).toMatchObject({ params: { path: { chat_id: '7', message_id: 'm1' }, query: { limit: 100 } } });
    expect(get.mock.calls[1][1]).toMatchObject({ params: { query: { limit: 100, after: 'p2' } } });
    expect(reactionsOf(target)).toHaveLength(120);
    await loadAllReactions(target);
    expect(get).toHaveBeenCalledTimes(2);
  });
});
