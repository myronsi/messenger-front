import { useEffect, useState } from 'react';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { Loader2 } from 'lucide-react';
import { isPasskeyCancelled } from '@/shared/api/passkeys';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { Button } from '@/shared/ui/button';
import { keyApi } from '../model/keyApi';
import { listPasskeyUnlocks, PasskeyOpensNothing, PasskeyWithoutPrf, unlockWithPasskey, type PasskeyUnlock } from '../model/passkeyUnlock';
import type { UnlockDeps } from '../model/unlockDevice';

export const UnlockWithPasskey = ({ runtime, onDone }: { runtime: UnlockDeps['runtime']; onDone: () => void }) => {
  const t = useLanguage().translations.historyProtection;
  const [unlocks, setUnlocks] = useState<PasskeyUnlock[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const supported = browserSupportsWebAuthn();

  useEffect(() => {
    if (!supported) return undefined;
    let active = true;
    void listPasskeyUnlocks(keyApi).then((found) => { if (active) setUnlocks(found); }, () => undefined);
    return () => { active = false; };
  }, [supported]);

  const unlock = async () => {
    setBusy(true);
    setError('');
    try {
      await unlockWithPasskey({ runtime, api: keyApi }, unlocks);
      onDone();
    } catch (caught) {
      if (isPasskeyCancelled(caught)) setError(t.passkeyCancelled);
      else if (caught instanceof PasskeyWithoutPrf) setError(t.passkeyNoPrf);
      else if (caught instanceof PasskeyOpensNothing) setError(t.passkeyOpensNothing);
      else setError(t.passkeyFailed);
    } finally {
      setBusy(false);
    }
  };

  if (!supported || !unlocks.length) return null;

  return <div className="flex flex-col gap-2">
    <Button variant="outline" className="h-11 self-start" disabled={busy} onClick={() => void unlock()}>
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{t.unlockWithPasskey}
    </Button>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
};
