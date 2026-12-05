import { useEffect, useState, useSyncExternalStore } from 'react';
import type { RuntimeState } from './cryptoRuntime';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import { loadE2eeSession, type SessionModule } from './runtimeLoader';

const idle: RuntimeState = { status: 'idle', userId: null };
const noSubscription = () => () => undefined;

export const useE2eeSession = () => {
  const [session, setSession] = useState<SessionModule | null>(null);
  useEffect(() => {
    if (!isE2eeEnabled()) return undefined;
    let active = true;
    void loadE2eeSession().then((loaded) => { if (active) setSession(loaded); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const state = useSyncExternalStore(
    session ? session.runtime.subscribe : noSubscription,
    () => session?.runtime.getState() ?? idle,
  );
  return { session, state };
};
