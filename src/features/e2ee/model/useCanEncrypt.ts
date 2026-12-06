import { useEffect, useState } from 'react';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import { keyApi } from './keyApi';
import { readProtection } from './setup';
import { useE2eeSession } from './useE2eeSession';

export const useCanEncrypt = (wanted: boolean) => {
  const { session, state } = useE2eeSession();
  const runtime = wanted && isE2eeEnabled() && state.status === 'ready' && session ? session.runtime : null;
  const [protection, setProtection] = useState<{ runtime: object; on: boolean } | null>(null);

  useEffect(() => {
    if (!runtime) return undefined;
    let active = true;
    void readProtection({ runtime, api: keyApi }).then(
      (status) => { if (active) setProtection({ runtime, on: status === 'on' }); },
      () => { if (active) setProtection({ runtime, on: false }); },
    );
    return () => { active = false; };
  }, [runtime]);

  if (!runtime) return false;
  return protection?.runtime === runtime ? protection.on : null;
};
