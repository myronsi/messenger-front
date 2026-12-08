import { useCallback, useRef, useState } from 'react';
import type { SessionLimit } from '@/shared/api/sessionLimit';
import { dropSignInPrf } from '@/shared/auth/historyUnlockPrf';
import { SessionLimitDialog, type SignedIn } from '../components/SessionLimitDialog';

export class SessionLimitCancelled extends Error {
  constructor() { super('Signing out another session was cancelled.'); }
}

export const isSessionLimitCancelled = (error: unknown) => error instanceof SessionLimitCancelled;

type Pending = { resolve: (result: SignedIn) => void; reject: (error: unknown) => void };

export const useSessionLimit = () => {
  const [limit, setLimit] = useState<SessionLimit | null>(null);
  const pending = useRef<Pending | null>(null);

  const ask = useCallback((next: SessionLimit) => new Promise<SignedIn>((resolve, reject) => {
    pending.current?.reject(new SessionLimitCancelled());
    pending.current = { resolve, reject };
    setLimit(next);
  }), []);

  const settle = (run: (current: Pending) => void) => {
    const current = pending.current;
    pending.current = null;
    setLimit(null);
    if (current) run(current);
  };

  const dialog = <SessionLimitDialog limit={limit}
    onResolved={(result) => settle((current) => current.resolve(result))}
    onCancel={() => {
      dropSignInPrf();
      settle((current) => current.reject(new SessionLimitCancelled()));
    }} />;

  return { ask, dialog };
};
