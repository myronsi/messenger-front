import { useCallback, useEffect, useState } from 'react';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { KeyRound } from 'lucide-react';
import { problemCode } from '@/shared/api/problem';
import { isPasskeyCancelled, listPasskeys, type PasskeyInfo } from '@/shared/api/passkeys';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { isTwoFactorCancelled, useTwoFactorConfirm } from '@/shared/ui/useTwoFactorConfirm';
import { keyApi } from '../model/keyApi';
import {
  enrollPasskeyUnlock, listPasskeyUnlocks, opensAtSignIn, PasskeyWithoutPrf, removePasskeyUnlock, type PasskeyDeps, type PasskeyUnlock,
} from '../model/passkeyUnlock';

type Step =
  | { kind: 'list' }
  | { kind: 'confirm'; remove: PasskeyUnlock | null }
  | { kind: 'choose' };

const isWrongPassword = (error: unknown) => ['invalid_credentials', 'invalid_password'].includes(problemCode(error) ?? '');

export const PasskeyUnlockSettings = ({ runtime }: { runtime: PasskeyDeps['runtime'] }) => {
  const t = useLanguage().translations.historyProtection;
  const twoFactor = useTwoFactorConfirm();
  const [unlocks, setUnlocks] = useState<PasskeyUnlock[]>([]);
  const [passkeys, setPasskeys] = useState<PasskeyInfo[]>([]);
  const [step, setStep] = useState<Step>({ kind: 'list' });
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const supported = browserSupportsWebAuthn();

  const load = useCallback(async () => {
    const [found, keys] = await Promise.all([listPasskeyUnlocks(keyApi), listPasskeys().catch(() => [])]);
    setUnlocks(found);
    setPasskeys(keys);
  }, []);

  useEffect(() => { void load().catch(() => undefined); }, [load]);

  const nameOf = (unlock: PasskeyUnlock) => passkeys.find((key) => key.id === unlock.credentialId)?.name ?? t.passkeyUnknown;
  const failure = (error: unknown) => {
    if (isPasskeyCancelled(error)) return t.passkeyCancelled;
    if (error instanceof PasskeyWithoutPrf) return t.passkeyNoPrf;
    if (isWrongPassword(error)) return t.wrongPassword;
    return t.passkeyFailed;
  };
  const close = (text?: string, error = false) => {
    setPassword('');
    setStep({ kind: 'list' });
    setNotice(text ? { text, error } : null);
  };

  const confirm = async (remove: PasskeyUnlock | null) => {
    setBusy(true);
    setNotice(null);
    try {
      await twoFactor.confirm((code) => keyApi.reauth({ password, ...(code ? { code } : {}) }));
      setPassword('');
      if (!remove) {
        setStep({ kind: 'choose' });
        return;
      }
      await removePasskeyUnlock(keyApi, remove.keyId);
      close(t.passkeyRemoved);
      await load();
    } catch (error) {
      if (!isTwoFactorCancelled(error)) setNotice({ text: failure(error), error: true });
    } finally {
      setBusy(false);
    }
  };

  const enroll = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await enrollPasskeyUnlock({ runtime, api: keyApi }, passkeys.map((key) => key.id));
      close(t.passkeyAdded);
      await load();
    } catch (error) {
      close(failure(error), true);
    } finally {
      setBusy(false);
    }
  };

  if (!supported) return null;

  return <section className="flex flex-col gap-2 border-t border-border pt-3" aria-labelledby="passkey-unlock-title">
    <h3 id="passkey-unlock-title" className="text-sm font-medium text-foreground">{t.passkeyTitle}</h3>
    <p className="text-xs text-muted-foreground">{t.passkeyHelp}</p>

    {unlocks.length > 0 && <ul className="flex flex-col gap-2">{unlocks.map((unlock) => <li key={unlock.keyId}
      className="flex items-center gap-3 rounded-lg bg-muted/50 p-3">
      <KeyRound className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">{nameOf(unlock)}</span>
        {!opensAtSignIn(unlock) && <span data-testid="passkey-add-again" className="block text-xs text-muted-foreground">{t.passkeyAddAgain}</span>}
      </span>
      <Button variant="ghost" className="h-11 px-2.5 text-[13px] text-destructive hover:text-destructive" disabled={busy || step.kind !== 'list'}
        aria-label={fillTemplate(t.passkeyRemoveLabel, { name: nameOf(unlock) })}
        onClick={() => { setNotice(null); setStep({ kind: 'confirm', remove: unlock }); }}>{t.passkeyRemove}</Button>
    </li>)}</ul>}

    {step.kind === 'list' && (passkeys.length > 0
      ? <Button variant="outline" className="h-11 self-start" disabled={busy} onClick={() => { setNotice(null); setStep({ kind: 'confirm', remove: null }); }}>
        {t.passkeyAdd}
      </Button>
      : <p className="text-xs text-muted-foreground">{t.passkeyNeedsSignInPasskey}</p>)}

    {step.kind === 'confirm' && <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); if (!busy) void confirm(step.remove); }}>
      <p className="text-xs text-muted-foreground">{t.passkeyConfirmDescription}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="passkey-unlock-password" className="text-[13px] font-medium text-subtle-foreground">{t.password}</Label>
        <Input id="passkey-unlock-password" type="password" autoComplete="current-password" className="h-11 border-input" required
          value={password} onChange={(event) => setPassword(event.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button className="h-11 font-semibold" disabled={busy || !password}>{step.remove ? t.passkeyRemove : t.passkeyContinue}</Button>
        <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => close()}>{t.cancel}</Button>
      </div>
    </form>}

    {step.kind === 'choose' && <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">{t.passkeyChooseHint}</p>
      <div className="flex flex-wrap gap-2">
        <Button className="h-11 font-semibold" disabled={busy} onClick={() => void enroll()}>{t.passkeyChoose}</Button>
        <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => close()}>{t.cancel}</Button>
      </div>
    </div>}

    {notice && <p role={notice.error ? 'alert' : 'status'} className={`text-sm ${notice.error ? 'text-destructive' : 'text-subtle-foreground'}`}>{notice.text}</p>}
    {twoFactor.dialog}
  </section>;
};
