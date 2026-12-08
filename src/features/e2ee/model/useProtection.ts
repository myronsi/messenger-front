import { useEffect, useState } from 'react';
import { keyApi } from './keyApi';
import { readProtection, type ProtectionStatus } from './setup';
import { useE2eeSession } from './useE2eeSession';

export const useProtection = (wanted = true) => {
  const { session, state } = useE2eeSession();
  const runtime = wanted && state.status === 'ready' && session ? session.runtime : null;
  const [status, setStatus] = useState<ProtectionStatus | null>(null);

  useEffect(() => {
    if (!runtime) return undefined;
    let active = true;
    const read = () => {
      void readProtection({ runtime, api: keyApi }).then((next) => { if (active) setStatus(next); }, () => undefined);
    };
    const stop = runtime.subscribeKeys(read);
    read();
    return () => {
      active = false;
      stop();
    };
  }, [runtime]);

  return runtime ? status : null;
};
