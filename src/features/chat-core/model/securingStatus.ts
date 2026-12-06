import { useSyncExternalStore } from 'react';

export const SLOW_SHARE_MS = 1_000;

const securing = new Map<string, { members: number; active: number }>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const whileSecuring = async <T,>(chatId: string, members: number, task: () => Promise<T>): Promise<T> => {
  let shown = false;
  const timer = setTimeout(() => {
    shown = true;
    const current = securing.get(chatId);
    securing.set(chatId, { members, active: (current?.active ?? 0) + 1 });
    emit();
  }, SLOW_SHARE_MS);
  try {
    return await task();
  } finally {
    clearTimeout(timer);
    const current = securing.get(chatId);
    if (shown && current) {
      if (current.active > 1) securing.set(chatId, { ...current, active: current.active - 1 });
      else securing.delete(chatId);
      emit();
    }
  }
};

export const securingMembers = (chatId: string) => securing.get(chatId)?.members ?? null;

export const useSecuringMembers = (chatId: string) => useSyncExternalStore(subscribe, () => securingMembers(chatId), () => null);
