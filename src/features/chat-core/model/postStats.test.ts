import { describe, expect, it } from 'vitest';
import type { Message } from '@/entities/message';
import { addReaction, applyMessageEdit, applyPostStats, buildMessageFromSocketEvent, removeReaction } from './messageUpdates';
import { parseServerEvent } from './socketEvents';

const post = (id: string, extra: Partial<Message> = {}): Message => ({
  id, sender: 'Channel', sender_id: '1', content: `post ${id}`, timestamp: 't', type: 'message', read_by: [],
  reactions: [], reaction_counts: [], view_count: 0, ...extra,
});

describe('applyPostStats', () => {
  it('replaces views and reaction counts of the listed posts only', () => {
    const own = [{ user_id: '2', reaction: '🔥' }];
    const before = [post('10', { reactions: own, view_count: 3, reaction_counts: [{ emoji: '🔥', count: 1 }] }), post('11', { view_count: 5 })];
    const next = applyPostStats(before, [{ message_id: '10', view_count: 1284, reaction_counts: [{ emoji: '👍', count: 57 }, { emoji: '🔥', count: 12 }] }]);
    expect(next[0]).toMatchObject({ view_count: 1284, reaction_counts: [{ emoji: '👍', count: 57 }, { emoji: '🔥', count: 12 }], reactions: own });
    expect(next[1]).toBe(before[1]);
  });

  it('keeps the same list when no listed post is loaded', () => {
    const before = [post('10')];
    expect(applyPostStats(before, [{ message_id: '99', view_count: 1, reaction_counts: [] }])).toBe(before);
  });

  it('takes comment counts and the per-post comment switch when they are sent', () => {
    const before = [post('10', { comment_count: 2, comments_enabled: true }), post('11', { comment_count: 4, comments_enabled: true })];
    const next = applyPostStats(before, [
      { message_id: '10', view_count: 1, reaction_counts: [], comment_count: 7, comments_enabled: false },
      { message_id: '11', view_count: 2, reaction_counts: [] },
    ]);
    expect(next[0]).toMatchObject({ comment_count: 7, comments_enabled: false });
    expect(next[1]).toMatchObject({ comment_count: 4, comments_enabled: true });
  });

  it('leaves deleted posts alone', () => {
    const before = [post('10', { is_deleted: true, view_count: null, reaction_counts: null })];
    expect(applyPostStats(before, [{ message_id: '10', view_count: 4, reaction_counts: [] }])).toBe(before);
  });
});

describe('own reactions in a channel', () => {
  it('adds the own reaction and counts it once', () => {
    const before = [post('10', { reaction_counts: [{ emoji: '👍', count: 4 }] })];
    const once = addReaction(before, '10', { user_id: '2', reaction: '👍' });
    const twice = addReaction(once, '10', { user_id: '2', reaction: '👍' });
    expect(twice[0].reaction_counts).toEqual([{ emoji: '👍', count: 5 }]);
    expect(twice[0].reactions).toEqual([{ user_id: '2', reaction: '👍' }]);
  });

  it('adds a new emoji with count one and keeps most first', () => {
    const before = [post('10', { reaction_counts: [{ emoji: '👍', count: 1 }] })];
    const next = addReaction(addReaction(before, '10', { user_id: '2', reaction: '🔥' }), '10', { user_id: '3', reaction: '🔥' });
    expect(next[0].reaction_counts).toEqual([{ emoji: '🔥', count: 2 }, { emoji: '👍', count: 1 }]);
  });

  it('removes the own reaction and drops an emoji that reaches zero', () => {
    const before = [post('10', { reactions: [{ user_id: '2', reaction: '🔥' }], reaction_counts: [{ emoji: '👍', count: 3 }, { emoji: '🔥', count: 1 }] })];
    const next = removeReaction(before, '10', '2', '🔥');
    expect(next[0].reactions).toEqual([]);
    expect(next[0].reaction_counts).toEqual([{ emoji: '👍', count: 3 }]);
  });

  it('does not count a removal of a reaction that was not there', () => {
    const before = [post('10', { reaction_counts: [{ emoji: '👍', count: 3 }] })];
    expect(removeReaction(before, '10', '2', '👍')).toEqual(before);
  });

  it('leaves group chats without counts', () => {
    const next = addReaction([post('10', { reaction_counts: null, view_count: null })], '10', { user_id: '2', reaction: '👍' });
    expect(next[0].reaction_counts).toBeNull();
  });

  it('keeps own reactions and stats when an edit arrives', () => {
    const before = [post('10', { reactions: [{ user_id: '2', reaction: '👍' }], view_count: 9, reaction_counts: [{ emoji: '👍', count: 2 }] })];
    const next = applyMessageEdit(before, '10', 'edited', 'e');
    expect(next[0]).toMatchObject({ content: 'edited', reactions: [{ user_id: '2', reaction: '👍' }], view_count: 9 });
  });
});

describe('post_stats and new posts on the socket', () => {
  it('parses poll_counts as a known event', () => {
    const event = { type: 'poll_counts', message_id: '9', version: 3, total_voters: 2, option_counts: [1, 1] };
    expect(parseServerEvent(event)).toEqual(event);
  });

  it('parses post_stats as a known event', () => {
    expect(parseServerEvent({ type: 'post_stats', items: [] })).toEqual({ type: 'post_stats', items: [] });
  });

  it('carries the stats of a new post into the message', () => {
    const message = buildMessageFromSocketEvent({
      type: 'message', data: { message_id: '10', content: 'hi' }, username: 'Channel', sender_id: '1', timestamp: 't',
      view_count: 0, reaction_counts: [],
    }, { currentUserId: '2', username: 'sub' });
    expect(message).toMatchObject({ view_count: 0, reaction_counts: [] });
  });

  it('leaves stats empty for group messages', () => {
    const message = buildMessageFromSocketEvent({
      type: 'message', data: { message_id: '10', content: 'hi' }, username: 'Alice', sender_id: '1', timestamp: 't',
    }, { currentUserId: '2', username: 'sub' });
    expect(message).toMatchObject({ view_count: null, reaction_counts: null });
  });
});
