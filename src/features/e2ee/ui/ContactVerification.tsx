import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { Button } from '@/shared/ui/button';
import type { ContactTrust } from '../model/verification';
import { useE2eeSession } from '../model/useE2eeSession';
import { useVerifications } from '../model/useVerifications';

const useContactTrust = (userId: string) => {
  const { session, state } = useE2eeSession();
  const { flow, views } = useVerifications();
  const [trust, setTrust] = useState<ContactTrust | null>(null);
  const [tick, setTick] = useState(0);
  const ready = state.status === 'ready' && !!session && !!flow;

  useEffect(() => {
    if (!ready) return undefined;
    return session.runtime.subscribeKeys(() => setTick((current) => current + 1));
  }, [ready, session]);

  useEffect(() => {
    if (!ready || !userId) return undefined;
    let active = true;
    void flow.contactTrust(userId).then((next) => { if (active) setTrust(next); }, () => undefined);
    return () => { active = false; };
  }, [ready, flow, userId, tick, views]);

  const refresh = useCallback(() => setTick((current) => current + 1), []);
  return { flow: ready ? flow : null, trust, refresh };
};

export const ContactVerification = ({ userId, name, banner = false }: { userId: string; name: string; banner?: boolean }) => {
  const t = useLanguage().translations.verification;
  const { flow, trust, refresh } = useContactTrust(userId);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const fill = (text: string) => fillTemplate(text, { user: name });

  const run = async (task: () => Promise<string>) => {
    setBusy(true);
    setMessage('');
    try {
      setMessage(await task());
    } catch {
      setMessage(t.failed);
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const verify = () => run(async () => ((await flow?.verifyUser(userId))?.length ? '' : fill(t.noDevices)));
  const approve = () => run(async () => { await flow?.approveIdentity(userId); return ''; });

  if (!flow || !trust || trust === 'unknown') return null;
  const changed = trust === 'changed' || trust === 'verified-changed';
  if (banner && !changed) return null;

  if (changed) {
    return <div role="alert" data-testid="contact-identity-changed"
      className="mx-3 my-2 flex flex-col gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-sm">
      <p className="flex items-start gap-2"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        {fill(trust === 'verified-changed' ? t.identityChangedVerified : t.identityChanged)}</p>
      {message && <p className="text-destructive">{message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {trust === 'verified-changed' && <Button size="sm" variant="outline" disabled={busy} onClick={() => void verify()}>{t.verifyAgain}</Button>}
        <Button size="sm" disabled={busy} onClick={() => void approve()}>{t.acceptChange}</Button>
      </div>
    </div>;
  }

  return <section data-testid="contact-verification" className="flex flex-col gap-2">
    {trust === 'verified'
      ? <p className="inline-flex items-center gap-1.5 self-start rounded-full bg-primary/15 px-3 py-1 text-sm font-medium text-primary">
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />{t.verified}
      </p>
      : <>
        <p className="text-sm text-muted-foreground">{fill(t.verifyHint)}</p>
        <Button variant="outline" className="self-start" disabled={busy} onClick={() => void verify()}>
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />{t.verify}
        </Button>
      </>}
    {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
  </section>;
};
