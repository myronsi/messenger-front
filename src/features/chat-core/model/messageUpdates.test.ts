import type { EntityId } from '@/shared/api/entityId';
import { describe, expect, it, vi } from 'vitest';
import type { ServerEvent } from '@myronsi/messenger-api';
import { applySealedPollUpdate, type Message } from '@/entities/message';
import { goServerEvent } from '@/shared/api/goSocket';
import {
  addReadReceipts,
  addReaction,
  addSealedReaction,
  applyMessageEdit,
  buildMessageFromSocketEvent,
  mergeIncomingMessage,
  removeReaction,
  removeSealedReaction,
} from './messageUpdates';
import type { NewMessageEvent } from './socketEvents';

const msg = (id: EntityId, extra: Partial<Message> = {}): Message => ({
  id, sender: 'alice', sender_id: 1, content: `m${id}`, timestamp: 't', type: 'message', read_by: [], ...extra,
});

const event = (extra: Partial<NewMessageEvent> = {}): NewMessageEvent => ({
  type: 'message', data: { message_id: 10, content: 'hello' }, username: 'Alice', sender_id: 1, timestamp: 't', ...extra,
});

describe('buildMessageFromSocketEvent', () => {
  it('maps a text event and marks it own by user id', () => {
    const result = buildMessageFromSocketEvent(event(), { currentUserId: 1, username: 'alice' });
    expect(result).toMatchObject({ id: 10, content: 'hello', is_own: true, is_live: true, reply_to: null, type: 'message' });
  });

  it('falls back to comparing usernames without a user id', () => {
    const result = buildMessageFromSocketEvent(event({ sender_id: undefined }), { currentUserId: 0, username: 'ALICE' });
    expect(result.is_own).toBe(true);
  });

  it('uses the whole data payload as content for file events', () => {
    const data = { message_id: 11, file_url: '/f.png', file_name: 'f.png', file_type: 'image/png', file_size: 3 };
    const result = buildMessageFromSocketEvent(event({ type: 'file', data }), { currentUserId: 2, username: 'bob' });
    expect(result.content).toBe(data);
    expect(result.is_own).toBe(false);
  });

  it('keeps the signature of a signed channel post', () => {
    expect(buildMessageFromSocketEvent(event({ signature: 'Adam' }), { currentUserId: 2, username: 'bob' }).signature).toBe('Adam');
    expect(buildMessageFromSocketEvent(event(), { currentUserId: 2, username: 'bob' }).signature).toBeNull();
  });

  it('keeps the sealed poll of an encrypted poll that arrives live, so it is drawn as a poll and takes vote updates', () => {
    const sealed = {
      anonymous: true, quiz: false, close_at: null, closed_at: null, can_close: false, version: 0, total_voters: 0, my_vote: null,
      reveal_key: null, votes_visible: true,
    };
    const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'cipher', session_id: 's', sender_key: 'k', device_id: 'd' };
    const message = {
      id: '30', chat_id: '5', type: 'poll', content: null, created_at: '2026-12-06T16:00:00Z', reactions: [],
      sender: { id: '7', username: 'anna', display_name: 'Anna' }, encrypted: envelope, franking: { commitment: 'c', tag: 't', key_id: 'k1' },
      sealed_poll: sealed,
    };
    const live = goServerEvent({ type: 'message', event_id: '1', chat_id: '5', data: { message } } as unknown as ServerEvent, '5');

    const result = buildMessageFromSocketEvent(live as NewMessageEvent, { currentUserId: '8', username: 'ben' });

    expect(result).toMatchObject({ id: '30', encrypted: envelope, sealed_poll: sealed });
    expect(applySealedPollUpdate([result], '30', { ...sealed, version: 1, total_voters: 1 })[0].sealed_poll).toMatchObject({ version: 1, total_voters: 1 });
  });
});

describe('mergeIncomingMessage', () => {
  it('replaces a message with the same id', () => {
    const result = mergeIncomingMessage([msg(1), msg(2)], msg(2, { content: 'new' }));
    expect(result.map((m) => m.content)).toEqual(['m1', 'new']);
  });

  it('replaces the optimistic text message and reports its temp id', () => {
    const onResolved = vi.fn();
    const pending = msg(-5, { content: 'hello', is_own: true });
    const result = mergeIncomingMessage([msg(1), pending], msg(10, { content: 'hello', client_temp_id: '-5' }), onResolved);
    expect(result.map((m) => m.id)).toEqual([1, 10]);
    expect(result[1]).toMatchObject({ client_temp_id: -5, is_own: true });
    expect(onResolved).toHaveBeenCalledWith(-5);
  });

  it('replaces an uploading file placeholder by its client temp id', () => {
    const content = { file_url: '', file_name: 'a.png', file_type: 'image/png', file_size: 5 };
    const pending = msg(-2, { type: 'file', content, upload_status: 'uploading' });
    const incoming = msg(20, { type: 'file', client_temp_id: '-2', content: { ...content, file_url: '/a.png' } });
    const result = mergeIncomingMessage([pending], incoming);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: 20, client_temp_id: -2 });
  });

  it('replaces an uploading placeholder by its temp id when the server re-encoded the file', () => {
    const content = { file_url: '', file_name: 'a.png', file_type: 'image/png', file_size: 5000 };
    const pending = msg(-2, { type: 'file', content, client_temp_id: -2, upload_status: 'uploading' });
    const incoming = msg('20', { type: 'file', client_temp_id: '-2', content: { ...content, file_url: '/a.png', file_size: 3100 } });
    const result = mergeIncomingMessage([pending], incoming);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: '20', client_temp_id: -2 });
  });

  it('keeps an uploading placeholder when a same-named file arrives with another temp id', () => {
    const content = { file_url: '', file_name: 'a.png', file_type: 'image/png', file_size: 5 };
    const pending = msg(-2, { type: 'file', content, client_temp_id: -2, upload_status: 'uploading' });
    const incoming = msg('20', { type: 'file', client_temp_id: 'other-device', content });
    expect(mergeIncomingMessage([pending], incoming).map((m) => m.id)).toEqual(['20', -2]);
  });

  it('keeps an uploading placeholder when another member sends a file with the same temp id', () => {
    const content = { file_url: '', file_name: 'a.png', file_type: 'image/png', file_size: 5 };
    const pending = msg(-2, { type: 'file', content, client_temp_id: -2, upload_status: 'uploading', is_own: true });
    const incoming = msg('20', { type: 'file', client_temp_id: '-2', sender: 'bob', sender_id: 2, content });
    const result = mergeIncomingMessage([pending], incoming);
    expect(result.map((m) => m.id)).toEqual(['20', -2]);
    expect(result[0].is_own).toBeUndefined();
  });

  it('appends unrelated messages', () => {
    expect(mergeIncomingMessage([msg(1)], msg(2)).map((m) => m.id)).toEqual([1, 2]);
  });

  it('sorts late live messages without losing precision', () => {
    const result = mergeIncomingMessage([msg('9007199254740993'), msg(-1)], msg('9007199254740992'));
    expect(result.map(m => m.id)).toEqual(['9007199254740992', '9007199254740993', -1]);
  });

  it('does not match identical text without a client temp id', () => {
    const pending = msg(-1, { content: 'ok' });
    expect(mergeIncomingMessage([pending], msg('2', { content: 'ok' })).map(m => m.id)).toEqual(['2', -1]);
  });

  it('matches two identical sends by their individual client ids even in reverse delivery order', () => {
    const start = [msg(-1, { content: 'ok' }), msg(-2, { content: 'ok' })];
    const second = mergeIncomingMessage(start, msg('11', { content: 'ok', client_temp_id: '-2' }));
    const first = mergeIncomingMessage(second, msg('10', { content: 'ok', client_temp_id: '-1' }));
    expect(first.map(m => [m.id, m.client_temp_id])).toEqual([['10', -1], ['11', -2]]);
  });
});

describe('applyMessageEdit', () => {
  it('updates only the edited message', () => {
    const result = applyMessageEdit([msg(1), msg(2)], 2, 'edited', 'time');
    expect(result[0].content).toBe('m1');
    expect(result[1]).toMatchObject({ content: 'edited', edited_at: 'time' });
  });

  it('keeps the file when its caption is removed', () => {
    const content = { file_url: '/a.png', file_name: 'a.png', file_type: 'image/png', file_size: 5, caption: 'old' };
    const [edited] = applyMessageEdit([msg(1, { type: 'file', content })], 1, null, 'time');
    expect(edited.content).toEqual({ ...content, caption: undefined });
  });

  it('changes only the caption of a file message', () => {
    const content = { file_url: '/a.png', file_name: 'a.png', file_type: 'image/png', file_size: 5, caption: 'old' };
    const [result] = applyMessageEdit([msg(3, { type: 'file', content })], 3, 'new caption', 'time');
    expect(result.content).toEqual({ ...content, caption: 'new caption' });
    expect(result.edited_at).toBe('time');
  });
});

describe('reactions', () => {
  const reaction = { user_id: 2, reaction: '👍' };

  it('adds a reaction once', () => {
    const once = addReaction([msg(1)], 1, reaction);
    const twice = addReaction(once, 1, reaction);
    expect(twice[0].reactions).toEqual([reaction]);
  });

  it('removes a matching reaction only', () => {
    const start = [msg(1, { reactions: [reaction, { user_id: 3, reaction: '👍' }] })];
    expect(removeReaction(start, 1, 2, '👍')[0].reactions).toEqual([{ user_id: 3, reaction: '👍' }]);
  });

  it('adds an encrypted reaction once by its id and removes it by that id, keeping the total', () => {
    const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };
    const sealed = (id: string) => ({ reaction_id: id, user_id: '2', created_at: '2026-12-06T10:00:00Z', encrypted: envelope });
    const start = [msg(1, { encrypted_reactions: [sealed('r1')], reaction_total: 51 })];

    const added = addSealedReaction(addSealedReaction(start, 1, sealed('r2')), 1, sealed('r2'));
    expect(added[0].encrypted_reactions?.map((item) => item.reaction_id)).toEqual(['r1', 'r2']);
    expect(added[0].reaction_total).toBe(52);

    const removed = removeSealedReaction(added, 1, 'r1');
    expect(removed[0].encrypted_reactions?.map((item) => item.reaction_id)).toEqual(['r2']);
    expect(removed[0].reaction_total).toBe(51);
  });
});

describe('addReadReceipts', () => {
  it('adds a receipt for the listed messages once per reader', () => {
    const first = addReadReceipts([msg(1), msg(2)], [1], 9, 'at', { username: 'bob' });
    expect(first[0].read_by).toEqual([expect.objectContaining({ user_id: 9, username: 'bob', read_at: 'at' })]);
    expect(first[1].read_by).toEqual([]);
    expect(addReadReceipts(first, [1], 9, 'later')[0].read_by).toHaveLength(1);
  });

  it('ignores events without a reader', () => {
    const start = [msg(1)];
    expect(addReadReceipts(start, [1], 0, 'at')).toBe(start);
  });
});

describe('buildMessageFromSocketEvent previews', () => {
  it('keeps the reply preview and the system flag of a live message', () => {
    const preview = { id: '10', sender: 'Ann', content: 'old', timestamp: '', type: 'message' as const, read_by: [] };
    const live = { ...event(), reply_preview: preview, is_system: true } as NewMessageEvent;
    const result = buildMessageFromSocketEvent(live, { currentUserId: 1, username: 'alice' });
    expect(result.reply_preview).toEqual(preview);
    expect(result.is_system).toBe(true);
  });
});
