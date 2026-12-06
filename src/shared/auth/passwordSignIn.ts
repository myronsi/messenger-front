import { useSyncExternalStore } from 'react';

const HOLD_MS = 5 * 60_000;

let signedInAt: number | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

const notify = () => listeners.forEach((listener) => listener());

export const markPasswordSignIn = (now = Date.now()) => {
  signedInAt = now;
  notify();
};

export const takePasswordSignIn = (now = Date.now()) => {
  const at = signedInAt;
  if (at === null) return false;
  signedInAt = null;
  notify();
  return now - at <= HOLD_MS;
};

export const usePasswordSignInPending = () => useSyncExternalStore(subscribe, () => signedInAt !== null, () => false);
