import { useCallback, useEffect, useRef, useState } from 'react';
import type { ServerEvent } from '@myronsi/messenger-api';
import type { EntityId } from '@/shared/api/entityId';
import { commentRootOf, realtime } from '@/shared/api/realtime';
import type { Message } from '@/entities/message';
import {
  deleteComment, editComment as patchComment, fetchComments, sendComment, toComment, type CommentCursor,
} from '../api/commentsApi';
import {
  addComment, applyPage, applyThreadStats, editComment, failLoading, initialThread, removeComment, startLoading,
  type PageDirection, type ThreadState,
} from './threadState';

export const THREAD_REFRESH_MS = 60_000;

const threadEvent = (type: 'thread_open' | 'thread_close', chatId: EntityId, postId: EntityId) => ({
  type, chat_id: String(chatId), client_temp_id: `thread:${crypto.randomUUID()}`, data: { message_id: String(postId) },
});

interface Options {
  chatId: EntityId;
  postId: EntityId;
  focusId?: EntityId | null;
  focusParentId?: EntityId | null;
}

export const useCommentThread = ({ chatId, postId, focusId = null, focusParentId = null }: Options) => {
  const [state, setState] = useState<ThreadState>(() => initialThread(postId));
  const stateRef = useRef(state);
  stateRef.current = state;
  const controllers = useRef(new Set<AbortController>());

  const load = useCallback(async (parentId: EntityId | null, cursor: CommentCursor, direction: PageDirection) => {
    const controller = new AbortController();
    controllers.current.add(controller);
    setState((current) => startLoading(current, parentId));
    try {
      const page = await fetchComments(chatId, parentId ?? postId, cursor, controller.signal);
      setState((current) => (current.postId === String(postId) ? applyPage(current, parentId, page, direction) : current));
    } catch {
      if (!controller.signal.aborted) setState((current) => failLoading(current, parentId));
    } finally {
      controllers.current.delete(controller);
    }
  }, [chatId, postId]);

  const loadFirst = useCallback(async () => {
    const anchor = focusParentId ?? focusId;
    await load(null, anchor ? { around: String(anchor) } : { after: '1' }, 'replace');
    if (focusParentId && focusId) await load(focusParentId, { around: String(focusId) }, 'replace');
  }, [focusId, focusParentId, load]);

  useEffect(() => {
    const running = controllers.current;
    setState(initialThread(postId));
    void loadFirst();
    return () => { running.forEach((controller) => controller.abort()); running.clear(); };
  }, [loadFirst, postId]);

  useEffect(() => {
    const open = () => realtime.sendIfOpen(threadEvent('thread_open', chatId, postId));
    const onFrame = (frame: ServerEvent) => {
      if (frame.chat_id !== String(chatId)) return;
      if (frame.type === 'message' && commentRootOf(frame) === String(postId)) setState((current) => addComment(current, toComment(frame.data.message)));
      else if (frame.type === 'edit' && commentRootOf(frame) === String(postId)) setState((current) => editComment(current, toComment(frame.data.message)));
      else if (frame.type === 'delete') setState((current) => removeComment(current, frame.data.message_id));
      else if (frame.type === 'post_stats') setState((current) => applyThreadStats(current, frame.data.items));
    };
    const release = realtime.subscribe({
      onOpen: ({ reconnected }) => {
        open();
        const top = stateRef.current.top;
        const last = top.items[top.items.length - 1];
        if (reconnected && top.loaded && !top.next && last) void load(null, { after: String(last.id) }, 'newer');
      },
      onEvent: onFrame,
    });
    open();
    const timer = window.setInterval(open, THREAD_REFRESH_MS);
    return () => {
      window.clearInterval(timer);
      realtime.sendIfOpen(threadEvent('thread_close', chatId, postId));
      release();
    };
  }, [chatId, load, postId]);

  const loadMore = useCallback(() => {
    const { top } = stateRef.current;
    if (top.next && !top.loading) void load(null, { after: top.next }, 'newer');
  }, [load]);

  const loadEarlier = useCallback(() => {
    const { top } = stateRef.current;
    if (top.earlier && !top.loading) void load(null, { before: top.earlier }, 'earlier');
  }, [load]);

  const loadReplies = useCallback((commentId: EntityId) => {
    const lane = stateRef.current.replies[String(commentId)];
    if (lane?.loading) return;
    void load(commentId, lane?.next ? { after: lane.next } : { after: '1' }, lane?.loaded ? 'newer' : 'replace');
  }, [load]);

  const send = useCallback(async (content: string, replyTo: Message | null) => {
    const comment = await sendComment(chatId, postId, content, replyTo?.id ?? null, crypto.randomUUID());
    setState((current) => addComment(current, comment, true));
    return comment;
  }, [chatId, postId]);

  const edit = useCallback(async (commentId: EntityId, content: string) => {
    const comment = await patchComment(commentId, content);
    setState((current) => editComment(current, comment));
  }, []);

  const remove = useCallback(async (commentId: EntityId) => {
    await deleteComment(commentId);
    setState((current) => removeComment(current, commentId));
  }, []);

  return { state, loadFirst, loadMore, loadEarlier, loadReplies, send, edit, remove };
};
