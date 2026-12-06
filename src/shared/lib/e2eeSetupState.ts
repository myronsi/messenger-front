import { useSyncExternalStore } from 'react';
import { problemCode } from '@/shared/api/problem';

export type E2eeSetupState = 'unknown' | 'needed' | 'done';

let state: E2eeSetupState = 'unknown';
let refreshes = 0;
let joinPrompt: { retry: () => void } | null = null;
let pendingRetry: (() => void) | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const getE2eeSetupState = () => state;

export const setE2eeSetupState = (next: E2eeSetupState) => {
  if (next === state) return;
  state = next;
  const retry = next === 'done' ? pendingRetry : null;
  if (retry) pendingRetry = null;
  notify();
  retry?.();
};

export const requestE2eeSetupRefresh = () => {
  refreshes += 1;
  notify();
};

export const askSetupToJoin = (retry: () => void) => {
  joinPrompt = { retry };
  if (state === 'done') state = 'needed';
  notify();
};

export const askSetupWhenNotReady = (error: unknown, retry: () => void) => {
  if (problemCode(error) !== 'e2ee_not_ready') return false;
  askSetupToJoin(retry);
  return true;
};

export const startSetupToJoin = () => {
  if (!joinPrompt) return;
  pendingRetry = joinPrompt.retry;
  joinPrompt = null;
  notify();
};

export const dismissSetupToJoin = () => {
  joinPrompt = null;
  notify();
};

export const useE2eeSetupState = () => useSyncExternalStore(subscribe, () => state);
export const useE2eeSetupRefreshes = () => useSyncExternalStore(subscribe, () => refreshes);
export const useSetupToJoinPrompt = () => useSyncExternalStore(subscribe, () => joinPrompt);

export const resetE2eeSetupState = () => {
  state = 'unknown';
  joinPrompt = null;
  pendingRetry = null;
  notify();
};
