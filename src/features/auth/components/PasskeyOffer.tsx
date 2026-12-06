import { useEffect, useRef, useState } from 'react';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { Loader2 } from 'lucide-react';
import { apiClient } from '@/shared/api/client';
import { registerPasskey } from '@/shared/api/passkeys';
import { ApiProblem } from '@/shared/api/problem';
import type { SignupProtection } from '@/shared/auth/signupProtection';
import { deviceLabel } from '@/shared/lib/deviceLabel';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { useLanguage } from '@/shared/contexts/LanguageContext';

const passkeyOfferFlag = (username: string) => `passkey_offer_dismissed:${username}`;

export const PasskeyOffer = ({ username, knownPassword = '', onDone, protection }: {
  username: string; knownPassword?: string; onDone: () => void; protection?: SignupProtection;
}) => {
  const t = useLanguage().translations.passkeyOffer;
  const [ready, setReady] = useState(false);
  const [name, setName] = useState(() => deviceLabel(navigator.userAgent));
  const [password, setPassword] = useState(knownPassword);
  const [askPassword, setAskPassword] = useState(!knownPassword);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    let active = true;
    const skip = () => { if (active) onDoneRef.current(); };
    if (!browserSupportsWebAuthn() || localStorage.getItem(passkeyOfferFlag(username)) === 'true') { skip(); return () => { active = false; }; }
    void apiClient.GET('/me/recovery-status').then(result => {
      if (!active) return;
      if (result.data?.passkeys_enabled) setReady(true);
      else skip();
    }).catch(skip);
    return () => { active = false; };
  }, [username]);

  const finish = () => {
    localStorage.setItem(passkeyOfferFlag(username), 'true');
    setPassword('');
    onDone();
  };

  const add = async () => {
    setBusy(true); setMessage('');
    try {
      const salt = protection?.passkeySalt();
      const added = await registerPasskey({ name, password }, salt);
      if (protection && salt) await protection.addPasskey({ credentialId: added.credentialId, salt, prfEnabled: added.prfEnabled, output: added.prfOutput });
      finish();
    }
    catch (error) {
      setMessage(error instanceof Error ? error.message : t.cancelled);
      if (!askPassword && error instanceof ApiProblem) { setAskPassword(true); setPassword(''); }
    }
    finally { setBusy(false); }
  };

  if (!ready) return <p role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />{t.loading}
  </p>;
  return <form className="flex flex-col gap-4" onSubmit={event => { event.preventDefault(); void add(); }}>
    <div className="flex flex-col gap-1.5">
      <h2 className="text-2xl font-bold tracking-tight text-foreground">{t.title}</h2>
      <p className="text-sm text-subtle-foreground">{t.description}</p>
    </div>
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="offer-passkey-name" className="text-[13px] font-medium text-subtle-foreground">{t.name}</Label>
      <Input id="offer-passkey-name" className="h-11 border-input text-[15px]" aria-describedby="offer-passkey-name-hint" maxLength={64} value={name} required onChange={event => setName(event.target.value)} />
      <p id="offer-passkey-name-hint" className="text-xs text-muted-foreground">{t.nameHint}</p>
    </div>
    {askPassword && <div className="flex flex-col gap-1.5">
      <Label htmlFor="offer-passkey-password" className="text-[13px] font-medium text-subtle-foreground">{t.password}</Label>
      <Input id="offer-passkey-password" className="h-11 border-input text-[15px]" aria-describedby="offer-passkey-password-hint" type="password" autoComplete="current-password" value={password}
        required onChange={event => setPassword(event.target.value)} />
      <p id="offer-passkey-password-hint" className="text-xs text-muted-foreground">{t.passwordHint}</p>
    </div>}
    {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
    <Button className="h-11 w-full text-[15px] font-semibold" disabled={busy || !password}>{busy ? t.waiting : t.submit}</Button>
    <Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={finish}>{t.notNow}</Button>
  </form>;
};
