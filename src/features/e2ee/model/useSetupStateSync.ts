import { useEffect, useRef } from 'react';
import { realtime } from '@/shared/api/realtime';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import { requestE2eeSetupRefresh, setE2eeSetupState, useE2eeSetupRefreshes, type E2eeSetupState } from '@/shared/lib/e2eeSetupState';
import { keyApi } from './keyApi';
import { readProtection, type ProtectionStatus } from './setup';
import { useE2eeSession } from './useE2eeSession';

export const setupStateOf = (status: ProtectionStatus): E2eeSetupState => (status === 'off' ? 'needed' : 'done');

export const useSetupStateSync = (onSetupNeeded: (chatId: string) => void) => {
  const { session, state } = useE2eeSession();
  const refreshes = useE2eeSetupRefreshes();
  const runtime = state.status === 'ready' && session ? session.runtime : null;
  const latest = useRef(onSetupNeeded);
  latest.current = onSetupNeeded;

  useEffect(() => {
    if (!runtime) return undefined;
    let active = true;
    void readProtection({ runtime, api: keyApi }).then((status) => { if (active) setE2eeSetupState(setupStateOf(status)); }, () => undefined);
    return () => { active = false; };
  }, [runtime, refreshes]);

  useEffect(() => (!isE2eeEnabled() ? undefined : realtime.subscribe({
    onEvent: (event) => {
      if (event.type !== 'e2ee_setup_needed' || !event.chat_id) return;
      requestE2eeSetupRefresh();
      latest.current(String(event.chat_id));
    },
  })), []);
};
