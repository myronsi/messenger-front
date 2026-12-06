import { useSyncExternalStore } from 'react';
import { problemCode } from '@/shared/api/problem';

export type E2eeOnboarding = 'open' | 'stopped';

let current: E2eeOnboarding = 'open';
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const setE2eeOnboarding = (next: E2eeOnboarding | null | undefined) => {
  const value = next === 'stopped' ? 'stopped' : 'open';
  if (value === current) return;
  current = value;
  listeners.forEach((listener) => listener());
};

export const isE2eeOnboardingStopped = () => current === 'stopped';

export const isOnboardingClosed = (error: unknown) => {
  if (problemCode(error) !== 'e2ee_onboarding_closed') return false;
  setE2eeOnboarding('stopped');
  return true;
};

export const useE2eeOnboardingStopped = () => useSyncExternalStore(subscribe, isE2eeOnboardingStopped, isE2eeOnboardingStopped);
