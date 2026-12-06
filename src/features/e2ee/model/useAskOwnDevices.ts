import { useEffect, useRef } from 'react';
import { takePasswordSignIn, usePasswordSignInPending } from '@/shared/auth/passwordSignIn';
import { keyApi } from './keyApi';
import { readProtection } from './setup';
import { useE2eeSession } from './useE2eeSession';

export const useAskOwnDevices = (onNoOtherDevice: () => void) => {
  const { session, state } = useE2eeSession();
  const pending = usePasswordSignInPending();
  const ready = state.status === 'ready' && session ? session : null;
  const latest = useRef(onNoOtherDevice);
  latest.current = onNoOtherDevice;

  useEffect(() => {
    if (!ready || !pending || !takePasswordSignIn()) return;
    void readProtection({ runtime: ready.runtime, api: keyApi })
      .then(async (status) => {
        if (status !== 'other-device') return;
        if (!await ready.verificationFlow.askOwnDevices()) latest.current();
      })
      .catch(() => undefined);
  }, [ready, pending]);
};
