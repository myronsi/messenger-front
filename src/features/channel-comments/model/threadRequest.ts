import { useSyncExternalStore } from 'react';
import type { EntityId } from '@/shared/api/entityId';

export interface ThreadRequest {
  chatId: string;
  postId: string;
  commentId: string | null;
  parentId: string | null;
  key: number;
}

let current: ThreadRequest | null = null;
let counter = 0;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

const idOrNull = (id: EntityId | null | undefined) => (id == null ? null : String(id));

export const requestCommentThread = (chatId: EntityId, postId: EntityId, commentId: EntityId | null = null, parentId: EntityId | null = null) => {
  counter += 1;
  current = { chatId: String(chatId), postId: String(postId), commentId: idOrNull(commentId), parentId: idOrNull(parentId), key: counter };
  emit();
};

export const consumeCommentThreadRequest = (key: number) => {
  if (current?.key !== key) return;
  current = null;
  emit();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useCommentThreadRequest = (chatId: EntityId) => useSyncExternalStore(
  subscribe,
  () => (current?.chatId === String(chatId) ? current : null),
  () => null,
);
