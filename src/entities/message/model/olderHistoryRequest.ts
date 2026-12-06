import { useSyncExternalStore } from 'react';
import type { EntityId } from '@/shared/api/entityId';

let current: string | null = null;
const listeners = new Set<() => void>();

const set = (next: string | null) => {
  current = next;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const requestDeleteOlder = (chatId: EntityId) => set(String(chatId));
export const closeDeleteOlder = () => set(null);
export const useDeleteOlderRequest = () => useSyncExternalStore(subscribe, () => current, () => null);
