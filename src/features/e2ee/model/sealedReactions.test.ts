import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  groupAndSortReactions, reactionContent, reactionsOf, REACTION_MSGTYPE, toggleReaction, type EncryptedReaction, type Message,
} from '@/entities/message';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { envelopeText, resetEncryptedTextCache, setEncryptedTextProvider } from '@/shared/lib/encryptedText';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, runtimes, sessionId, userId } from '../test/setupDevice';
import type { SessionModule } from './runtimeLoader';
import { protectHistory } from './setup';
import { createTextProvider } from './textProvider';

const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const benSession = 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21';
const anna = userId.slice(1, userId.indexOf(':'));
const ben = benId.slice(1, benId.indexOf(':'));
const chatId = '5f0c9a2e-7b3d-4e1f-a6c8-9d2b4e6f8a13';
const WAIT = { timeout: 20_000, interval: 50 };

type Device = Awaited<ReturnType<typeof device>>;

const providerOf = (owner: Device) => createTextProvider(async () => ({ runtime: owner.runtime }) as unknown as SessionModule, owner.api);

const protect = async (server: FakeKeyServer, deviceId: string, owner: string) => {
  const created = await device(server, deviceId, owner);
  await protectHistory({ runtime: created.runtime, api: created.api, reauth: async () => { server.reauth(deviceId); } }, createRecoveryKey());
  return created;
};

const messageWith = (sealed: EncryptedReaction[], id = 'm1') => ({
  id, chat_id: chatId, sender_id: ben, sender: 'Ben', content: 'hi', type: 'message', timestamp: '2026-12-06T10:00:00Z', read_by: [],
  reactions: [], encrypted_reactions: sealed, reaction_total: sealed.length,
}) as unknown as Message;

const socket = () => ({ readyState: WebSocket.OPEN, send: vi.fn(), close: vi.fn() });

describe('encrypted reactions between two real devices', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    setEncryptedTextProvider(null);
    resetEncryptedTextCache();
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  it('counts the same user and emoji once, keeps every row id, and removes the own rows by id', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await protect(server, sessionId, userId);
    const benDevice = await protect(server, benSession, benId);
    const sealing = providerOf(annaDevice);
    const seal = async (reactionId: string, emoji: string): Promise<EncryptedReaction> => {
      const { envelope } = await sealing.encrypt({ chatId, memberIds: [ben], body: emoji, content: reactionContent(emoji, 'm1') });
      return { reaction_id: reactionId, user_id: anna, encrypted: envelope, created_at: '2026-12-06T10:00:01Z' };
    };
    const sealed = [await seal('r1', '👍'), await seal('r2', '👍'), await seal('r3', 'c:42')];
    expect(JSON.stringify(sealed)).not.toContain('👍');
    setEncryptedTextProvider(providerOf(benDevice));
    let message = messageWith(sealed);

    const reactions = await vi.waitFor(() => {
      benDevice.runtime.requestSync();
      const read = reactionsOf(message);
      expect(read).toHaveLength(2);
      return read;
    }, WAIT);

    expect(reactions).toEqual(expect.arrayContaining([
      { user_id: anna, reaction: '👍', reaction_ids: ['r1', 'r2'] },
      { user_id: anna, reaction: 'c:42', reaction_ids: ['r3'] },
    ]));
    expect(groupAndSortReactions(reactions).find((group) => group.reaction === '👍')?.users).toHaveLength(1);

    const sent = socket();
    expect(toggleReaction(sent, message, anna, '👍')).toBe('removed');
    expect(sent.send.mock.calls.map(([payload]) => JSON.parse(payload as string))).toEqual([
      { type: 'reaction_remove', message_id: 'm1', reaction_id: 'r1' },
      { type: 'reaction_remove', message_id: 'm1', reaction_id: 'r2' },
    ]);

    message = { ...message, encrypted_reactions: message.encrypted_reactions?.filter((item) => !['r1', 'r2'].includes(String(item.reaction_id))) };
    expect(reactionsOf(message)).toEqual([{ user_id: anna, reaction: 'c:42', reaction_ids: ['r3'] }]);
  }, 60_000);

  it('refuses a reaction the server moved to another message, and one that names no message', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await protect(server, sessionId, userId);
    const benDevice = await protect(server, benSession, benId);
    const sealing = providerOf(annaDevice);
    const seal = async (reactionId: string, emoji: string, content: Record<string, unknown>): Promise<EncryptedReaction> => {
      const { envelope } = await sealing.encrypt({ chatId, memberIds: [ben], body: emoji, content });
      return { reaction_id: reactionId, user_id: anna, encrypted: envelope, created_at: '2026-12-06T10:00:01Z' };
    };
    const moved = await seal('r1', '👍', reactionContent('👍', 'm1'));
    const own = await seal('r2', '❤️', reactionContent('❤️', 'm2'));
    const untargeted = await seal('r3', '🎉', { msgtype: REACTION_MSGTYPE, body: '🎉', emoji: '🎉' });
    setEncryptedTextProvider(providerOf(benDevice));
    const second = messageWith([moved, own, untargeted], 'm2');
    const read = (reaction: EncryptedReaction) => envelopeText({
      chatId, senderId: anna, messageId: `m2/reaction/${reaction.reaction_id}`, sentAt: reaction.created_at, envelope: reaction.encrypted,
    });

    await vi.waitFor(() => {
      benDevice.runtime.requestSync();
      reactionsOf(second);
      expect([moved, own, untargeted].map((reaction) => read(reaction).kind)).toEqual(['text', 'text', 'text']);
    }, WAIT);

    const opened = read(moved);
    expect(opened.kind === 'text' && opened.content).toMatchObject({ msgtype: REACTION_MSGTYPE, emoji: '👍', 'm.relates_to': { event_id: 'm1' } });
    expect(reactionsOf(second)).toEqual([{ user_id: anna, reaction: '❤️', reaction_ids: ['r2'] }]);
  }, 60_000);

  it('never reads a message envelope as a reaction', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await protect(server, sessionId, userId);
    const benDevice = await protect(server, benSession, benId);
    const { envelope } = await providerOf(annaDevice).encrypt({ chatId, memberIds: [ben], body: '👍' });
    setEncryptedTextProvider(providerOf(benDevice));
    const message = messageWith([{ reaction_id: 'r9', user_id: anna, encrypted: envelope, created_at: '2026-12-06T10:00:01Z' }]);

    await new Promise((resolve) => { setTimeout(resolve, 1500); });
    benDevice.runtime.requestSync();
    await new Promise((resolve) => { setTimeout(resolve, 1500); });

    expect(reactionsOf(message)).toEqual([]);
  }, 60_000);
});
