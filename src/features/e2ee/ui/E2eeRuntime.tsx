import { useEffect } from 'react';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import { loadE2eeSession } from '../model/runtimeLoader';

const E2eeRuntime = () => {
  useEffect(() => {
    if (!isE2eeEnabled()) return undefined;
    let stop: (() => void) | null = null;
    let cancelled = false;
    void loadE2eeSession().then((session) => {
      if (!cancelled) stop = session.startE2eeSession();
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  return null;
};

export default E2eeRuntime;
