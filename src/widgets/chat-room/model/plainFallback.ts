import { useSyncExternalStore } from 'react';

const fallbacks = new Set<string>();
const listeners = new Set<() => void>();

const keyOf = (username: string, chatName: string) => `${username.toLowerCase()}\n${chatName.toLowerCase()}`;
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const notePlainFallback = (username: string, chatName: string) => {
  fallbacks.add(keyOf(username, chatName));
  emit();
};

export const dismissPlainFallback = (username: string, chatName: string) => {
  if (fallbacks.delete(keyOf(username, chatName))) emit();
};

export const usePlainFallback = (username: string, chatName: string) => useSyncExternalStore(subscribe, () => fallbacks.has(keyOf(username, chatName)));
