import { useSyncExternalStore } from 'react';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import { useE2eeSetupState } from '@/shared/lib/e2eeSetupState';

export const SETUP_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

export interface SetupPromptState {
  asked: boolean;
  open: boolean;
  firstPromptedAt: number | null;
}

const initial: SetupPromptState = { asked: false, open: false, firstPromptedAt: null };
let state = initial;
const listeners = new Set<() => void>();

const update = (next: Partial<SetupPromptState>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const setupDeadline = (firstPromptedAt: number | null) => (firstPromptedAt === null ? null : firstPromptedAt + SETUP_GRACE_MS);

export const isSetupRequired = (firstPromptedAt: number | null, now = Date.now()) => {
  const deadline = setupDeadline(firstPromptedAt);
  return deadline !== null && now >= deadline;
};

export const askForSetup = (firstPromptedAt: number | null) => update({ asked: true, open: true, firstPromptedAt });
export const openSetupPrompt = () => update({ open: true });
export const closeSetupPrompt = () => update({ open: false });
export const resetSetupPrompt = () => update(initial);
export const getSetupPrompt = () => state;

export const useSetupPrompt = () => useSyncExternalStore(subscribe, () => state);

export const useSetupPending = () => {
  const prompt = useSetupPrompt();
  const setupState = useE2eeSetupState();
  return isE2eeEnabled() && prompt.asked && setupState === 'needed';
};

export const useSetupRequired = () => {
  const pending = useSetupPending();
  const { firstPromptedAt } = useSetupPrompt();
  return pending && isSetupRequired(firstPromptedAt);
};
