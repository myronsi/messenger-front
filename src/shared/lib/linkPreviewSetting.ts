import { useSyncExternalStore } from 'react';
import { onAccountCleared } from '@/shared/auth/accountStorage';

export const LINK_PREVIEWS_KEY = 'messenger.linkPreviews';

const listeners = new Set<() => void>();

const read = () => {
  try {
    return localStorage.getItem(LINK_PREVIEWS_KEY) !== 'off';
  } catch {
    return true;
  }
};

let enabled = typeof localStorage === 'undefined' ? true : read();

const changed = () => listeners.forEach((listener) => listener());

export const linkPreviewsEnabled = () => enabled;

export const setLinkPreviewsEnabled = (next: boolean) => {
  enabled = next;
  try {
    if (next) localStorage.removeItem(LINK_PREVIEWS_KEY);
    else localStorage.setItem(LINK_PREVIEWS_KEY, 'off');
  } catch {
    return changed();
  }
  return changed();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useLinkPreviewsEnabled = () => useSyncExternalStore(subscribe, linkPreviewsEnabled, () => true);

onAccountCleared(() => {
  enabled = true;
  changed();
});
