import { useEffect, useRef, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { createRecoveryKey, formatRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { getAccessToken } from '@/shared/auth/session';
import { getTokenSubject } from '@/shared/auth/tokenClaims';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useCurrentUsername } from '@/shared/contexts/CurrentUsernameContext';
import { closeSetupPrompt, isSetupRequired, setupDeadline, useSetupPrompt } from '@/shared/lib/e2eeSetupPrompt';
import { requestE2eeSetupRefresh } from '@/shared/lib/e2eeSetupState';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { ModalSurface } from '@/shared/ui/ModalSurface';
import { RecoveryKeyReceipt } from '@/shared/ui/RecoveryKeyReceipt';
import { useTwoFactorConfirm } from '@/shared/ui/useTwoFactorConfirm';
import type { CryptoRuntime } from '../model/cryptoRuntime';
import { readInterruptedSetup } from '../model/interruptedSetup';
import { keyApi } from '../model/keyApi';
import { runProtectionSetup, type SetupFailure } from '../model/protectionSetup';
import { randomKeyId } from '../model/secretStorage';
import type { SetupStep } from '../model/setup';
import type { SetupMarker } from '../model/setupMarker';
import { useE2eeSession } from '../model/useE2eeSession';
import { FinishSetup } from './FinishSetup';
import { PasskeyUnlockSettings } from './PasskeyUnlockSettings';

type Key = Uint8Array<ArrayBuffer>;
type Phase =
  | { kind: 'loading' }
  | { kind: 'key'; key: Key }
  | { kind: 'password'; key: Key; registered: boolean; error?: string }
  | { kind: 'working'; key: Key; step: SetupStep }
  | { kind: 'finish'; marker: SetupMarker }
  | { kind: 'done' };

const keyOf = (phase: Phase) => ('key' in phase ? phase.key : null);

const ProtectMessagesFlow = ({ runtime, firstPromptedAt }: { runtime: CryptoRuntime; firstPromptedAt: number | null }) => {
  const { translations, language } = useLanguage();
  const t = translations.protectPrompt;
  const th = translations.historyProtection;
  const username = useCurrentUsername();
  const twoFactor = useTwoFactorConfirm();
  const userId = getTokenSubject(getAccessToken());
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [password, setPassword] = useState('');
  const [running, setRunning] = useState(false);
  const pendingKeyId = useRef(randomKeyId());
  const mounted = useRef<AbortController | null>(null);
  const latest = useRef(phase);
  latest.current = phase;
  const required = isSetupRequired(firstPromptedAt);
  const deadline = setupDeadline(firstPromptedAt);

  useEffect(() => {
    const controller = new AbortController();
    mounted.current = controller;
    let active = true;
    const start = (marker: SetupMarker | null) => {
      if (active) setPhase(marker ? { kind: 'finish', marker } : { kind: 'key', key: createRecoveryKey() });
    };
    void (userId ? readInterruptedSetup(keyApi, userId) : Promise.resolve(null)).then(start, () => start(null));
    return () => {
      active = false;
      controller.abort();
      keyOf(latest.current)?.fill(0);
    };
  }, [userId]);

  const close = () => {
    if (running) return;
    keyOf(phase)?.fill(0);
    closeSetupPrompt();
  };

  const finished = () => {
    setPassword('');
    requestE2eeSetupRefresh();
    setPhase({ kind: 'done' });
  };

  const failureText = (failure: SetupFailure) => (failure === 'password-needed' ? undefined
    : failure === 'wrong-password' ? th.wrongPassword : failure === 'after-recovery' ? th.afterRecovery
      : failure === 'strong-factor-too-new' ? th.strongFactorTooNew : failure === 'paused' ? th.paused : th.failed);

  const run = async (key: Key, registered: boolean, proof?: string) => {
    if (running) return;
    setRunning(true);
    try {
      const result = await runProtectionSetup({
        runtime, userId, confirm: twoFactor.confirm, pendingKeyId: pendingKeyId.current, signal: mounted.current?.signal,
        onStep: (step) => setPhase({ kind: 'working', key, step }), onRecoveryKeyChanged: () => setPassword(''),
      }, key, registered, proof);
      if (result.ok) {
        key.fill(0);
        finished();
      } else if (result.failure !== 'cancelled') {
        setPhase({ kind: 'password', key, registered: result.registered, error: failureText(result.failure) });
      }
    } finally {
      setRunning(false);
    }
  };

  const stepText = (step: SetupStep) => (step === 'cross-signing' ? th.stepCrossSigning : step === 'backup' ? th.stepBackup : th.stepSecretStorage);
  const deadlineText = deadline === null ? '' : new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(deadline);
  const leave = <Button type="button" variant="outline" className="h-11" disabled={running} onClick={close}>{required ? t.readOnly : t.later}</Button>;

  return <ModalSurface label={t.title} onDismiss={close} dismissOnBackdrop={false}
    className="fixed inset-0 z-11002 flex animate-fade-in items-center justify-center bg-background/80 p-4 backdrop-blur-xs">
    <div data-testid="protect-messages-dialog"
      className="motion-panel-in flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-lg">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
        <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />{t.title}
      </h2>

      {phase.kind === 'loading' && <Loader2 className="h-5 w-5 animate-spin self-center text-muted-foreground" aria-label={th.statusStarting} />}

      {phase.kind === 'key' && <>
        <p className="text-sm text-subtle-foreground">{t.intro}</p>
        <p role="note" className="text-sm font-medium text-foreground">{t.replaces}</p>
        {(required || deadlineText) && <p className="text-xs text-muted-foreground">{required ? t.required : fillTemplate(t.laterUntil, { date: deadlineText })}</p>}
        <RecoveryKeyReceipt recoveryKey={formatRecoveryKey(phase.key)} username={username} required fileNote={th.fileNote}
          onContinue={() => void run(phase.key, false)} />
        {running && <Loader2 className="h-5 w-5 animate-spin self-center text-muted-foreground" aria-hidden="true" />}
        <div className="flex">{leave}</div>
      </>}

      {phase.kind === 'password' && <form className="flex flex-col gap-3"
        onSubmit={(event) => { event.preventDefault(); void run(phase.key, phase.registered, phase.registered ? undefined : password); }}>
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium text-foreground">{t.passwordTitle}</h3>
          <p className="text-xs text-muted-foreground">{t.passwordDescription}</p>
        </div>
        {!phase.registered && <div className="flex flex-col gap-1.5">
          <Label htmlFor="protect-messages-password" className="text-[13px] font-medium text-subtle-foreground">{th.password}</Label>
          <Input id="protect-messages-password" type="password" autoComplete="current-password" className="h-11 border-input" required
            value={password} onChange={(event) => setPassword(event.target.value)} />
        </div>}
        {phase.error && <p role="alert" className="text-sm text-destructive">{phase.error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button className="h-11 font-semibold" disabled={running || (!phase.registered && !password)}>{phase.registered ? th.tryAgain : th.confirm}</Button>
          {leave}
        </div>
      </form>}

      {phase.kind === 'working' && <p role="status" className="flex items-center gap-2 text-sm text-subtle-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{stepText(phase.step)}
      </p>}

      {phase.kind === 'finish' && <FinishSetup runtime={runtime} marker={phase.marker} onDone={finished} onCancel={close}
        onStartOver={() => setPhase({ kind: 'key', key: createRecoveryKey() })} />}

      {phase.kind === 'done' && <>
        <p role="status" className="text-sm text-foreground">{t.done}</p>
        <p className="text-xs text-muted-foreground">{t.passkeyHint}</p>
        <PasskeyUnlockSettings runtime={runtime} />
        <Button className="h-11 self-start font-semibold" onClick={close}>{t.close}</Button>
      </>}
      {twoFactor.dialog}
    </div>
  </ModalSurface>;
};

export const ProtectMessagesDialog = () => {
  const prompt = useSetupPrompt();
  const { session, state } = useE2eeSession();
  if (!prompt.open || state.status !== 'ready' || !session) return null;
  return <ProtectMessagesFlow runtime={session.runtime} firstPromptedAt={prompt.firstPromptedAt} />;
};
