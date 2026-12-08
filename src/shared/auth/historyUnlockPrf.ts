import { useSyncExternalStore } from 'react';
import { onAccountCleared } from './accountStorage';

export const HISTORY_UNLOCK_PRF_SALT: Uint8Array<ArrayBuffer> = new TextEncoder().encode('messenger/passkey/history-unlock/v1');

const HOLD_MS = 5 * 60_000;

export interface SignInPrf {
  credentialId: string;
  output: Uint8Array<ArrayBuffer>;
}

let held: (SignInPrf & { at: number }) | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

const notify = () => listeners.forEach((listener) => listener());

export const copyAndWipe = (source: BufferSource): Uint8Array<ArrayBuffer> => {
  const view = ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer as ArrayBuffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source);
  const copy = new Uint8Array(view);
  view.fill(0);
  return copy;
};

export const dropSignInPrf = () => {
  if (!held) return;
  held.output.fill(0);
  held = null;
  notify();
};

export const holdSignInPrf = (credentialId: string, output: Uint8Array<ArrayBuffer>, now = Date.now()) => {
  if (held) held.output.fill(0);
  held = { credentialId, output, at: now };
  notify();
};

export const takeSignInPrf = (now = Date.now()): SignInPrf | null => {
  const value = held;
  if (!value) return null;
  held = null;
  notify();
  if (now - value.at > HOLD_MS) {
    value.output.fill(0);
    return null;
  }
  return { credentialId: value.credentialId, output: value.output };
};

export const useSignInPrfHeld = () => useSyncExternalStore(subscribe, () => held !== null, () => false);

onAccountCleared(dropSignInPrf);
