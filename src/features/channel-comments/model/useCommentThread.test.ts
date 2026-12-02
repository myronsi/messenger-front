import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeListener } from '@/shared/api/realtime';
import type { Message } from '@/entities/message';

const socket = vi.hoisted(() => ({
  listeners: new Set<RealtimeListener>(),
  sent: [] as Array<{ type: string; chat_id: string; data: { message_id: string } }>,
}));

vi.mock('@/shared/api/realtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/api/realtime')>();
  return {
    ...actual,
    realtime: {
      sendIfOpen: (event: { type: string; chat_id: string; data: { message_id: string } }) => { socket.sent.push(event); return true; },
      subscribe: (listener: RealtimeListener) => { socket.listeners.add(listener); return () => { socket.listeners.delete(listener); }; },
    },
  };
});

const api = vi.hoisted(() => ({
  fetchComments: vi.fn(),
  sendComment: vi.fn(),
  editComment: vi.fn(),
  deleteComment: vi.fn(),
}));

vi.mock('../api/commentsApi', () => ({
  ...api,
  toComment: (message: Message) => ({ ...message, timestamp: (message as unknown as { created_at: string }).created_at }),
}));

import { THREAD_REFRESH_MS, useCommentThread } from './useCommentThread';

const comment = (id: string, extra: Partial<Message> = {}) => ({
  id, sender: 'Ann', sender_id: '5', content: `comment ${id}`, created_at: '2026-12-01T10:00:00Z', type: 'message', read_by: [], reactions: [],
  thread_root_id: '100', parent_id: null, comment_count: 0, ...extra,
}) as unknown as Message;

const emit = (frame: unknown) => socket.listeners.forEach((listener) => listener.onEvent?.(frame as never));

beforeEach(() => {
  socket.listeners.clear();
  socket.sent.length = 0;
  api.fetchComments.mockResolvedValue({ items: [comment('1')], next: null, earlier: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('useCommentThread', () => {
  it('loads the first comments oldest first', async () => {
    const { result } = renderHook(() => useCommentThread({ chatId: '42', postId: '100' }));
    await waitFor(() => expect(result.current.state.top.items).toHaveLength(1));
    expect(api.fetchComments).toHaveBeenCalledWith('42', '100', { after: '1' }, expect.any(AbortSignal));
  });

  it('opens a search hit around the comment, and around its parent for a reply', async () => {
    renderHook(() => useCommentThread({ chatId: '42', postId: '100', focusId: '7', focusParentId: '3' }));
    await waitFor(() => expect(api.fetchComments).toHaveBeenCalledTimes(2));
    expect(api.fetchComments).toHaveBeenNthCalledWith(1, '42', '100', { around: '3' }, expect.any(AbortSignal));
    expect(api.fetchComments).toHaveBeenNthCalledWith(2, '42', '3', { around: '7' }, expect.any(AbortSignal));
  });

  it('sends thread_open, repeats it every minute and sends thread_close on close', () => {
    vi.useFakeTimers();
    const { unmount } = renderHook(() => useCommentThread({ chatId: '42', postId: '100' }));
    expect(socket.sent.map((event) => event.type)).toEqual(['thread_open']);
    expect(socket.sent[0]).toMatchObject({ chat_id: '42', data: { message_id: '100' } });
    act(() => { vi.advanceTimersByTime(THREAD_REFRESH_MS); });
    expect(socket.sent.map((event) => event.type)).toEqual(['thread_open', 'thread_open']);
    unmount();
    expect(socket.sent[socket.sent.length - 1]?.type).toBe('thread_close');
    expect(socket.listeners.size).toBe(0);
  });

  it('applies new, edited and deleted comments of this post only', async () => {
    const { result } = renderHook(() => useCommentThread({ chatId: '42', postId: '100' }));
    await waitFor(() => expect(result.current.state.top.loaded).toBe(true));
    act(() => {
      emit({ type: 'message', chat_id: '42', data: { message: comment('2') } });
      emit({ type: 'message', chat_id: '42', data: { message: comment('3', { thread_root_id: '200' }) } });
      emit({ type: 'message', chat_id: '43', data: { message: comment('4') } });
    });
    expect(result.current.state.top.items.map((item) => item.id)).toEqual(['1', '2']);
    act(() => { emit({ type: 'edit', chat_id: '42', data: { message: comment('2', { content: 'changed' }) } }); });
    expect(result.current.state.top.items[1].content).toBe('changed');
    act(() => { emit({ type: 'delete', chat_id: '42', data: { message_id: '1', scope: 'everyone' } }); });
    expect(result.current.state.top.items.map((item) => item.id)).toEqual(['2']);
  });

  it('adds an own comment from the send response', async () => {
    api.sendComment.mockResolvedValue(comment('9', { timestamp: 't' } as Partial<Message>));
    const { result } = renderHook(() => useCommentThread({ chatId: '42', postId: '100' }));
    await waitFor(() => expect(result.current.state.top.loaded).toBe(true));
    await act(async () => { await result.current.send('hello', null); });
    expect(api.sendComment).toHaveBeenCalledWith('42', '100', 'hello', null, expect.any(String));
    expect(result.current.state.top.items.map((item) => item.id)).toEqual(['1', '9']);
  });
});
