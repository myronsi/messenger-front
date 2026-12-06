import { useEffect, useRef } from 'react';
import { takeSignInPrf, useSignInPrfHeld } from '@/shared/auth/historyUnlockPrf';
import { requestE2eeSetupRefresh } from '@/shared/lib/e2eeSetupState';
import { keyApi } from './keyApi';
import { unlockAfterPasskeySignIn } from './passkeyUnlock';
import { readProtection } from './setup';
import { useE2eeSession } from './useE2eeSession';

export const useSignInUnlock = (onUnlocked: () => void) => {
  const { session, state } = useE2eeSession();
  const held = useSignInPrfHeld();
  const runtime = state.status === 'ready' && session ? session.runtime : null;
  const latest = useRef(onUnlocked);
  latest.current = onUnlocked;

  useEffect(() => {
    if (!runtime || !held) return;
    const prf = takeSignInPrf();
    if (!prf) return;
    const deps = { runtime, api: keyApi };
    void readProtection(deps)
      .then((status) => (status === 'other-device' ? unlockAfterPasskeySignIn(deps, prf) : null))
      .then((restored) => {
        if (!restored) return;
        requestE2eeSetupRefresh();
        latest.current();
      })
      .catch(() => undefined)
      .finally(() => prf.output.fill(0));
  }, [runtime, held]);
};
