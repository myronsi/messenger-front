import { useEffect, useRef } from 'react';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import { askForSetup, resetSetupPrompt } from '@/shared/lib/e2eeSetupPrompt';
import { useE2eeSetupState, type E2eeSetupState } from '@/shared/lib/e2eeSetupState';
import { isSetupRunning } from './setup';
import { firstSetupPrompt } from './setupPromptDate';
import { useE2eeSession } from './useE2eeSession';

export const useSetupPromptSync = (loadFirstPrompt: () => Promise<number> = firstSetupPrompt) => {
  const setupState = useE2eeSetupState();
  const { session, state } = useE2eeSession();
  const runtime = state.status === 'ready' && session ? session.runtime : null;
  const first = useRef<E2eeSetupState>('unknown');
  const asked = useRef(false);

  useEffect(() => resetSetupPrompt, []);

  useEffect(() => {
    if (first.current === 'unknown') first.current = setupState;
    if (!isE2eeEnabled() || !runtime || asked.current || first.current !== 'needed' || setupState !== 'needed') return undefined;
    if (isSetupRunning(runtime)) return undefined;
    asked.current = true;
    let active = true;
    void loadFirstPrompt().then((at) => at, () => null).then((at) => { if (active) askForSetup(at); });
    return () => { active = false; };
  }, [runtime, setupState, loadFirstPrompt]);
};
