import { useSyncExternalStore } from 'react';

const KEY = 'messenger-low-data';
const listeners = new Set<() => void>();

export const isLowDataMode = () => {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
};

export const setLowDataMode = (on: boolean) => {
  try {
    if (on) localStorage.setItem(KEY, 'on');
    else localStorage.removeItem(KEY);
  } catch {
    return;
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useLowDataMode = () => useSyncExternalStore(subscribe, isLowDataMode, () => false);
