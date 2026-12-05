import { useEffect } from 'react';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import { setEncryptedTextProvider } from '@/shared/lib/encryptedText';
import { loadE2eeSession } from '../model/runtimeLoader';
import { createTextProvider } from '../model/textProvider';
import { VerificationDialog } from './VerificationDialog';

const E2eeRuntime = () => {
  useEffect(() => {
    if (!isE2eeEnabled()) return undefined;
    let stop: (() => void) | null = null;
    let cancelled = false;
    setEncryptedTextProvider(createTextProvider(loadE2eeSession));
    void loadE2eeSession().then((session) => {
      if (!cancelled) stop = session.startE2eeSession();
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      setEncryptedTextProvider(null);
      stop?.();
    };
  }, []);
  return isE2eeEnabled() ? <VerificationDialog /> : null;
};

export default E2eeRuntime;
