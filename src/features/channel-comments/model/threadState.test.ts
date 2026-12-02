import { describe, expect, it } from 'vitest';
import type { Message } from '@/entities/message';
import {
  addComment, applyPage, applyThreadStats, editComment, findComment, initialThread, removeComment, startLoading,
} from './threadState';

const comment = (id: string, extra: Partial<Message> = {}): Message => ({
  id, sender: 'Ann', sender_id: '5', content: `comment ${id}`, timestamp: '2026-12-01T10:00:00Z', type: 'message', read_by: [],
  thread_root_id: '100', parent_id: null, comment_count: 0, ...extra,
});

const loaded = (items: Message[], next: string | null = null) => applyPage(initialThread('100'), null, { items, next, earlier: null }, 'replace');

describe('comment pages', () => {
  it('keeps top-level comments oldest first and merges newer pages', () => {
    const first = loaded([comment('3'), comment('1')], '3');
    const second = applyPage(first, null, { items: [comment('4'), comment('3')], next: null, earlier: null }, 'newer');
    expect(second.top.items.map((item) => item.id)).toEqual(['1', '3', '4']);
    expect(second.top.next).toBeNull();
    expect(second.top.loaded).toBe(true);
  });

  it('keeps the newer cursor when earlier comments arrive', () => {
    const around = applyPage(initialThread('100'), null, { items: [comment('5')], next: '5', earlier: '5' }, 'replace');
    const earlier = applyPage(around, null, { items: [comment('2')], next: null, earlier: null }, 'earlier');
    expect(earlier.top).toMatchObject({ next: '5', earlier: null });
    expect(earlier.top.items.map((item) => item.id)).toEqual(['2', '5']);
  });

  it('loads replies into their own lane', () => {
    const state = applyPage(startLoading(loaded([comment('1', { comment_count: 1 })]), '1'), '1',
      { items: [comment('2', { parent_id: '1' })], next: null, earlier: null }, 'replace');
    expect(state.replies['1'].items.map((item) => item.id)).toEqual(['2']);
    expect(state.top.items).toHaveLength(1);
  });
});

describe('live comments', () => {
  it('appends a new top-level comment when the end of the list is loaded', () => {
    const state = addComment(loaded([comment('1')]), comment('2'));
    expect(state.top.items.map((item) => item.id)).toEqual(['1', '2']);
  });

  it('waits for paging when the end of the list is not loaded yet, except for own comments', () => {
    const partial = loaded([comment('1')], '1');
    expect(addComment(partial, comment('9')).top.items).toHaveLength(1);
    expect(addComment(partial, comment('9'), true).top.items.map((item) => item.id)).toEqual(['1', '9']);
  });

  it('ignores comments of other posts', () => {
    const state = loaded([comment('1')]);
    expect(addComment(state, comment('2', { thread_root_id: '200' }))).toBe(state);
  });

  it('counts a reply on its top-level comment once, also when the echo arrives', () => {
    const state = loaded([comment('1', { comment_count: 2 })]);
    const reply = comment('7', { parent_id: '1' });
    const once = addComment(state, reply, true);
    const echo = addComment(once, reply);
    expect(echo.top.items[0].comment_count).toBe(3);
    expect(echo.replies['1']).toBeUndefined();
  });

  it('shows a reply in an opened replies lane', () => {
    const opened = applyPage(loaded([comment('1', { comment_count: 1 })]), '1', { items: [comment('2', { parent_id: '1' })], next: null, earlier: null }, 'replace');
    const next = addComment(opened, comment('3', { parent_id: '1', reply_to: '2' }));
    expect(next.replies['1'].items.map((item) => item.id)).toEqual(['2', '3']);
    expect(next.top.items[0].comment_count).toBe(2);
  });

  it('edits a comment wherever it is', () => {
    const opened = applyPage(loaded([comment('1')]), '1', { items: [comment('2', { parent_id: '1' })], next: null, earlier: null }, 'replace');
    const next = editComment(opened, comment('2', { parent_id: '1', content: 'fixed', edited_at: '2026-12-01T11:00:00Z' }));
    expect(findComment(next, '2')).toMatchObject({ content: 'fixed', edited_at: '2026-12-01T11:00:00Z' });
  });

  it('removes a reply and lowers the reply count; removing a top-level comment drops its replies', () => {
    const opened = applyPage(loaded([comment('1', { comment_count: 1 }), comment('3')]), '1',
      { items: [comment('2', { parent_id: '1' })], next: null, earlier: null }, 'replace');
    const withoutReply = removeComment(opened, '2');
    expect(withoutReply.replies['1'].items).toEqual([]);
    expect(withoutReply.top.items[0].comment_count).toBe(0);
    const withoutTop = removeComment(opened, '1');
    expect(withoutTop.top.items.map((item) => item.id)).toEqual(['3']);
    expect(withoutTop.replies['1']).toBeUndefined();
    expect(removeComment(opened, '99')).toBe(opened);
  });

  it('takes reply counts and reaction counts from post_stats', () => {
    const state = loaded([comment('1', { comment_count: 1 })]);
    const next = applyThreadStats(state, [{ message_id: '1', view_count: 3, reaction_counts: [{ emoji: '👍', count: 2 }], comment_count: 4 }]);
    expect(next.top.items[0]).toMatchObject({ comment_count: 4, view_count: 3, reaction_counts: [{ emoji: '👍', count: 2 }] });
    expect(applyThreadStats(state, [{ message_id: '99', comment_count: 1 }])).toBe(state);
  });
});
