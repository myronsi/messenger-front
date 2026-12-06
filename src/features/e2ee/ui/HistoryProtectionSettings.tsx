import { useEffect, useRef, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { problemCode, problemStatus } from '@/shared/api/problem';
import { createRecoveryKey, deriveRecoveryVerifier, formatRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { getAccessToken } from '@/shared/auth/session';
import { getTokenSubject } from '@/shared/auth/tokenClaims';
import { setE2eeSetupState } from '@/shared/lib/e2eeSetupState';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { isOnboardingClosed, useE2eeOnboardingStopped } from '@/shared/lib/e2eeOnboarding';
import { NotAuditedNote } from './NotAuditedNote';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { RecoveryKeyReceipt } from '@/shared/ui/RecoveryKeyReceipt';
import { isTwoFactorCancelled, useTwoFactorConfirm } from '@/shared/ui/useTwoFactorConfirm';
import { reauthWithRecoveryKey, replaceWithDeviceRecoveryKey } from '../model/accountApi';
import { markSetupStarted, readInterruptedSetup, untilLeft } from '../model/interruptedSetup';
import { keyApi } from '../model/keyApi';
import { randomKeyId } from '../model/secretStorage';
import { isSetupRunning, protectHistory, ReauthAfterRecovery, readProtection, type ProtectionStatus, type SetupStep } from '../model/setup';
import { clearSetupMarker, type SetupMarker } from '../model/setupMarker';
import { useE2eeSession } from '../model/useE2eeSession';
import { setupStateOf } from '../model/useSetupStateSync';
import { FinishSetup } from './FinishSetup';
import { PasskeyUnlockSettings } from './PasskeyUnlockSettings';
import { UnlockWithPasskey } from './UnlockWithPasskey';
import { UnlockWithRecoveryKey } from './UnlockWithRecoveryKey';

type Key = Uint8Array<ArrayBuffer>;
type Phase =
  | { kind: 'status'; notice?: string }
  | { kind: 'key'; key: Key }
  | { kind: 'password'; key: Key; registered: boolean; error?: string }
  | { kind: 'working'; key: Key; step: SetupStep }
  | { kind: 'finish'; marker: SetupMarker }
  | { kind: 'unlock' }
  | { kind: 'replace' };

const isWrongPassword = (error: unknown) => ['invalid_credentials', 'invalid_password'].includes(problemCode(error) ?? '');
const isAfterRecovery = (error: unknown) => problemStatus(error) === 409 && problemCode(error) === 'conflict';
const isRefused = (error: unknown) => { const status = problemStatus(error) ?? 0; return status >= 400 && status < 500; };

export const HistoryProtectionSettings = ({ username, onRecoveryKeyChanged, onDismissSafetyChange }: {
  username: string; onRecoveryKeyChanged?: () => void; onDismissSafetyChange?: (blocked: boolean) => void;
}) => {
  const t = useLanguage().translations.historyProtection;
  const { session, state } = useE2eeSession();
  const twoFactor = useTwoFactorConfirm();
  const [status, setStatus] = useState<ProtectionStatus | null>(null);
  const [interrupted, setInterrupted] = useState<SetupMarker | null>(null);
  const userId = getTokenSubject(getAccessToken());
  const [phase, setPhase] = useState<Phase>({ kind: 'status' });
  const [password, setPassword] = useState('');
  const pendingKeyId = useRef(randomKeyId());
  const busy = useRef(false);
  const [running, setRunning] = useState(false);
  const mounted = useRef<AbortController | null>(null);
  const ready = state.status === 'ready' && session !== null;
  const [keysTick, setKeysTick] = useState(0);
  const [verifyError, setVerifyError] = useState('');
  const paused = useE2eeOnboardingStopped() && status === 'off';

  useEffect(() => { if (status) setE2eeSetupState(setupStateOf(status)); }, [status]);

  useEffect(() => {
    if (!ready) return undefined;
    return session.runtime.subscribeKeys(() => setKeysTick((tick) => tick + 1));
  }, [ready, session]);

  useEffect(() => {
    if (!ready || phase.kind !== 'status') return undefined;
    let active = true;
    void readProtection({ runtime: session.runtime, api: keyApi }).then((next) => { if (active) setStatus(next); }, () => undefined);
    if (userId) void readInterruptedSetup(keyApi, userId).then((marker) => { if (active) setInterrupted(marker); }, () => undefined);
    return () => { active = false; };
  }, [ready, session, phase.kind, userId, keysTick]);

  const blocked = phase.kind !== 'status';
  useEffect(() => { onDismissSafetyChange?.(blocked); }, [blocked, onDismissSafetyChange]);
  useEffect(() => () => onDismissSafetyChange?.(false), [onDismissSafetyChange]);
  useEffect(() => {
    const controller = new AbortController();
    mounted.current = controller;
    return () => controller.abort();
  }, []);

  const verifyHere = async () => {
    setVerifyError('');
    try {
      await session?.verificationFlow.verifyThisDevice();
    } catch {
      setVerifyError(t.verifyFailed);
    }
  };

  const finish = (key: Key, notice?: string) => {
    key.fill(0);
    setPassword('');
    setPhase({ kind: 'status', notice });
  };

  const run = async (key: Key, registered: boolean) => {
    if (busy.current) return;
    busy.current = true;
    setRunning(true);
    try {
      await runOnce(key, registered);
    } finally {
      busy.current = false;
      setRunning(false);
    }
  };

  const runOnce = async (key: Key, registered: boolean) => {
    if (!session) return;
    if (isSetupRunning(session.runtime)) {
      setPhase({ kind: 'password', key, registered, error: t.failed });
      return;
    }
    const verifier = await deriveRecoveryVerifier(key);
    try {
      if (!registered) {
        if (userId) await markSetupStarted(keyApi, userId, pendingKeyId.current);
        await twoFactor.confirm((code) => replaceWithDeviceRecoveryKey({ password, code }, verifier));
        onRecoveryKeyChanged?.();
      }
    } catch (error) {
      if (userId && !registered && (isTwoFactorCancelled(error) || isRefused(error))) clearSetupMarker(userId);
      if (isTwoFactorCancelled(error)) return;
      const message = isWrongPassword(error) ? t.wrongPassword : isAfterRecovery(error) ? t.afterRecovery : t.failed;
      setPhase({ kind: 'password', key, registered, error: message });
      return;
    }
    setPassword('');
    try {
      await protectHistory({
        runtime: session.runtime,
        api: keyApi,
        reauth: () => untilLeft(twoFactor.confirm((code) => reauthWithRecoveryKey(verifier, code)), mounted.current?.signal),
      }, key, (step) => setPhase({ kind: 'working', key, step }), pendingKeyId.current);
      if (userId) clearSetupMarker(userId);
      setInterrupted(null);
      setStatus('on');
      finish(key, t.done);
    } catch (error) {
      const message = isOnboardingClosed(error) ? t.paused : error instanceof ReauthAfterRecovery ? t.afterRecovery : t.failed;
      setPhase({ kind: 'password', key, registered: true, error: message });
    }
  };

  const statusText = !session ? t.statusStarting
    : state.status === 'unavailable' ? t.statusUnavailable
      : state.status === 'integrity-failed' ? t.statusIntegrityFailed
      : state.status === 'waiting' ? t.statusWaiting
        : !ready || !status ? t.statusStarting
          : status === 'on' ? t.statusOn : status === 'other-device' ? t.statusOtherDevice : t.statusOff;

  const stepText = (step: SetupStep) => (step === 'cross-signing' ? t.stepCrossSigning : step === 'backup' ? t.stepBackup : t.stepSecretStorage);

  return <div className="flex flex-col gap-3 px-4 py-3">
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
        {t.title}
        {status === 'on' && <ShieldCheck className="h-4 w-4 text-primary" aria-label={t.summaryOn} />}
      </div>
      <p className="text-xs text-muted-foreground">{t.description}</p>
      <NotAuditedNote />
    </div>

    {phase.kind === 'status' && <>
      <p role="status" className="text-sm text-subtle-foreground">{phase.notice ?? (ready && interrupted ? t.interrupted : statusText)}</p>
      {ready && paused && <p data-testid="e2ee-setup-paused" className="text-sm text-subtle-foreground">{t.paused}</p>}
      {ready && interrupted && !paused && <Button className="h-11 self-start font-semibold" onClick={() => setPhase({ kind: 'finish', marker: interrupted })}>
        {t.finishSetup}
      </Button>}
      {ready && status === 'other-device' && !interrupted && <div className="flex flex-wrap gap-2">
        <Button className="h-11 font-semibold" onClick={() => void verifyHere()}>{t.verifyWithDevice}</Button>
        <Button variant="outline" className="h-11" onClick={() => setPhase({ kind: 'unlock' })}>{t.useRecoveryKey}</Button>
      </div>}
      {ready && status === 'other-device' && !interrupted && <UnlockWithPasskey runtime={session.runtime}
        onDone={() => setPhase({ kind: 'status', notice: t.unlocked })} />}
      {verifyError && <p role="alert" className="text-sm text-destructive">{verifyError}</p>}
      {ready && status && !paused && <Button className="h-11 self-start font-semibold" variant={status === 'off' && !interrupted ? 'default' : 'outline'}
        onClick={() => setPhase(status === 'other-device' ? { kind: 'replace' } : { kind: 'key', key: createRecoveryKey() })}>
        {status === 'off' ? t.turnOn : t.setUpAgain}
      </Button>}
      {ready && status === 'on' && <PasskeyUnlockSettings runtime={session.runtime} />}
    </>}

    {phase.kind === 'replace' && <>
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium text-foreground">{t.replaceTitle}</h3>
        <p role="alert" className="text-xs text-muted-foreground">{t.replaceWarning}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="destructive" className="h-11 font-semibold" onClick={() => setPhase({ kind: 'key', key: createRecoveryKey() })}>{t.replaceConfirm}</Button>
        <Button variant="outline" className="h-11" onClick={() => setPhase({ kind: 'status' })}>{t.cancel}</Button>
      </div>
    </>}

    {phase.kind === 'unlock' && session && <UnlockWithRecoveryKey runtime={session.runtime}
      onDone={() => setPhase({ kind: 'status', notice: t.unlocked })} onCancel={() => setPhase({ kind: 'status' })} />}

    {phase.kind === 'key' && <>
      <p className="text-sm text-subtle-foreground">{t.keyIntro}</p>
      <RecoveryKeyReceipt recoveryKey={formatRecoveryKey(phase.key)} username={username} required fileNote={t.fileNote}
        onContinue={() => setPhase({ kind: 'password', key: phase.key, registered: false })} />
    </>}

    {phase.kind === 'password' && <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void run(phase.key, phase.registered); }}>
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium text-foreground">{t.confirmTitle}</h3>
        <p className="text-xs text-muted-foreground">{t.confirmDescription}</p>
      </div>
      {!phase.registered && <div className="flex flex-col gap-1.5">
        <Label htmlFor="history-protection-password" className="text-[13px] font-medium text-subtle-foreground">{t.password}</Label>
        <Input id="history-protection-password" type="password" autoComplete="current-password" className="h-11 border-input" required
          value={password} onChange={(event) => setPassword(event.target.value)} />
      </div>}
      {phase.error && <p role="alert" className="text-sm text-destructive">{phase.error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button className="h-11 font-semibold" disabled={running || (!phase.registered && !password)}>{phase.registered ? t.tryAgain : t.confirm}</Button>
        <Button type="button" variant="outline" className="h-11" disabled={running} onClick={() => finish(phase.key)}>{t.cancel}</Button>
      </div>
    </form>}

    {phase.kind === 'finish' && session && <FinishSetup runtime={session.runtime} marker={phase.marker}
      onDone={() => { setInterrupted(null); setStatus('on'); setPhase({ kind: 'status', notice: t.done }); }}
      onCancel={() => setPhase({ kind: 'status' })}
      onStartOver={() => { setInterrupted(null); setPhase({ kind: 'key', key: createRecoveryKey() }); }} />}

    {phase.kind === 'working' && <p role="status" className="flex items-center gap-2 text-sm text-subtle-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{stepText(phase.step)}
    </p>}
    {twoFactor.dialog}
  </div>;
};
