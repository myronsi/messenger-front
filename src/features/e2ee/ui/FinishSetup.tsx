import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { problemCode, problemStatus } from '@/shared/api/problem';
import { isOnboardingClosed } from '@/shared/lib/e2eeOnboarding';
import { deriveRecoveryVerifier, parseRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { isTwoFactorCancelled, useTwoFactorConfirm } from '@/shared/ui/useTwoFactorConfirm';
import { reauthWithRecoveryKey } from '../model/accountApi';
import type { CryptoRuntime } from '../model/cryptoRuntime';
import { SetupLeft, untilLeft } from '../model/interruptedSetup';
import { keyApi } from '../model/keyApi';
import { isStrongFactorTooNew, protectHistory, ReauthAfterRecovery, wouldReplaceBackup, type SetupStep } from '../model/setup';
import { clearSetupMarker, type SetupMarker } from '../model/setupMarker';
import { PreviousKeyMismatch, restoreStoredSecrets } from '../model/storedSecrets';

const deviceKey = (text: string) => {
  const parsed = parseRecoveryKey(text);
  return parsed?.kind === 'device' ? parsed.key : null;
};

export const FinishSetup = ({ runtime, marker, onDone, onCancel, onStartOver }: {
  runtime: Pick<CryptoRuntime, 'use' | 'sessionKey'>; marker: SetupMarker; onDone: () => void; onCancel: () => void; onStartOver: () => void;
}) => {
  const t = useLanguage().translations.historyProtection;
  const twoFactor = useTwoFactorConfirm();
  const [saved, setSaved] = useState('');
  const [previous, setPrevious] = useState('');
  const [step, setStep] = useState<SetupStep | null>(null);
  const [error, setError] = useState('');
  const [keyRefused, setKeyRefused] = useState(false);
  const [replaceWarning, setReplaceWarning] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const mounted = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    mounted.current = controller;
    return () => controller.abort();
  }, []);

  const failure = (caught: unknown) => {
    if (isOnboardingClosed(caught)) return t.paused;
    if (caught instanceof PreviousKeyMismatch) return t.previousKeyWrong;
    if (isStrongFactorTooNew(caught)) return t.strongFactorTooNew;
    if (caught instanceof ReauthAfterRecovery || (problemStatus(caught) === 409 && problemCode(caught) === 'conflict')) return t.afterRecovery;
    return [400, 403].includes(problemStatus(caught) ?? 0) ? t.finishWrongKey : t.failed;
  };

  const submit = async (allowReplace: boolean) => {
    if (running.current) return;
    const key = deviceKey(saved);
    const old = previous.trim() ? deviceKey(previous) : null;
    if (!key || (previous.trim() && !old)) { setError(t.finishKeyInvalid); return; }
    running.current = true;
    setBusy(true); setError(''); setKeyRefused(false);
    try {
      const verifier = await deriveRecoveryVerifier(key);
      const reauth = () => untilLeft(twoFactor.confirm((code) => reauthWithRecoveryKey(verifier, code)), mounted.current?.signal);
      await reauth().catch((caught: unknown) => {
        if (problemStatus(caught) === 403) setKeyRefused(true);
        throw caught;
      });
      await restoreStoredSecrets({ runtime, api: keyApi }, key, old, marker.pendingKeyId);
      if (!allowReplace && await wouldReplaceBackup({ runtime, api: keyApi })) {
        setReplaceWarning(true);
        return;
      }
      await protectHistory({ runtime, api: keyApi, reauth }, key, setStep, marker.pendingKeyId);
      clearSetupMarker(marker.userId);
      onDone();
    } catch (caught) {
      if (!isTwoFactorCancelled(caught) && !(caught instanceof SetupLeft)) setError(failure(caught));
    } finally {
      key.fill(0);
      old?.fill(0);
      running.current = false;
      setBusy(false);
      setStep(null);
    }
  };

  const stepText = step === 'cross-signing' ? t.stepCrossSigning : step === 'backup' ? t.stepBackup : t.stepSecretStorage;

  return <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void submit(replaceWarning); }}>
    <div className="flex flex-col gap-1">
      <h3 className="text-sm font-medium text-foreground">{t.finishTitle}</h3>
      <p className="text-xs text-muted-foreground">{t.finishDescription}</p>
    </div>
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="finish-setup-key" className="text-[13px] font-medium text-subtle-foreground">{t.savedKey}</Label>
      <Input id="finish-setup-key" type="password" autoComplete="off" className="h-11 border-input" required maxLength={128}
        value={saved} onChange={(event) => { setSaved(event.target.value); setReplaceWarning(false); }} />
    </div>
    {marker.storageCheck !== null && <div className="flex flex-col gap-1.5">
      <Label htmlFor="finish-setup-previous" className="text-[13px] font-medium text-subtle-foreground">{t.previousKey}</Label>
      <Input id="finish-setup-previous" type="password" autoComplete="off" className="h-11 border-input" maxLength={128}
        value={previous} onChange={(event) => setPrevious(event.target.value)} />
      <p className="text-xs text-muted-foreground">{t.previousKeyHint}</p>
    </div>}
    {step && step !== 'done' && <p role="status" className="flex items-center gap-2 text-sm text-subtle-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{stepText}
    </p>}
    {replaceWarning && <p role="alert" className="text-sm text-destructive">{t.finishReplaceWarning}</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button className="h-11 font-semibold" variant={replaceWarning ? 'destructive' : 'default'} disabled={busy || !saved.trim()}>
        {replaceWarning ? t.finishReplaceConfirm : t.finishSetup}
      </Button>
      <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={onCancel}>{t.cancel}</Button>
      {keyRefused && <Button type="button" variant="outline" className="h-11" disabled={busy}
        onClick={() => { clearSetupMarker(marker.userId); onStartOver(); }}>{t.startOver}</Button>}
    </div>
    {twoFactor.dialog}
  </form>;
};
