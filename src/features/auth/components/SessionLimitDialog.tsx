import { useEffect, useState } from 'react';
import { problemStatus } from '@/shared/api/problem';
import { readSessionLimit, resolveSessionLimit, type SessionLimit } from '@/shared/api/sessionLimit';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { localeOf } from '@/shared/lang/languages';
import { deviceLabel } from '@/shared/lib/deviceLabel';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { locationLabel } from '@/shared/lib/locationLabel';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';

export type SignedIn = Awaited<ReturnType<typeof resolveSessionLimit>>;

const isExpired = (error: unknown) => [401, 404, 410].includes(problemStatus(error) ?? 0);

export const SessionLimitDialog = ({ limit, onResolved, onCancel, now = Date.now }: {
  limit: SessionLimit | null; onResolved: (result: SignedIn) => void; onCancel: () => void; now?: () => number;
}) => {
  const { language, translations } = useLanguage();
  const t = translations.sessionLimit;
  const [current, setCurrent] = useState(limit);
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  useEffect(() => { setCurrent(limit); setChosen(''); setError(''); setExpired(false); setBusy(false); }, [limit]);
  const locale = localeOf(language, undefined);

  const submit = async () => {
    if (!current || !chosen) return;
    if (now() >= current.expiresAt) {
      setExpired(true);
      return;
    }
    setBusy(true); setError('');
    try {
      onResolved(await resolveSessionLimit(current.pendingLogin, chosen));
    } catch (caught) {
      const next = readSessionLimit(caught, now());
      if (next) {
        setCurrent({ ...next, expiresAt: current.expiresAt, sessions: next.sessions.filter((session) => session.id !== chosen) });
        setChosen('');
        setError(t.alreadyEnded);
      } else if (isExpired(caught)) setExpired(true);
      else setError(t.failed);
    } finally {
      setBusy(false);
    }
  };

  return <Dialog open={Boolean(limit)} onOpenChange={(open) => { if (!open && !busy) onCancel(); }}>
    <DialogContent className="max-w-md" hideClose={busy} onPointerDownOutside={(event) => event.preventDefault()}>
      <DialogHeader>
        <DialogTitle>{t.title}</DialogTitle>
        <DialogDescription>{fillTemplate(t.description, { count: String(current?.sessions.length ?? 0) })}</DialogDescription>
      </DialogHeader>
      {expired ? <p role="alert" className="text-sm text-destructive">{t.expired}</p> : <>
        <RadioGroup value={chosen} onValueChange={setChosen} aria-label={t.title} className="max-h-72 gap-0 overflow-y-auto rounded-xl border border-border">
          {current?.sessions.map((session) => <label key={session.id} htmlFor={`session-limit-${session.id}`}
            className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-border px-3 py-2.5 last:border-b-0 hover:bg-muted/60">
            <RadioGroupItem id={`session-limit-${session.id}`} value={session.id} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-foreground">{session.device ? deviceLabel(session.device) : t.unknownDevice}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {locationLabel(session.location, language) ?? t.unknownPlace} · {fillTemplate(t.lastActive, {
                  date: new Date(session.last_used_at).toLocaleString(locale),
                })}
              </span>
            </span>
          </label>)}
        </RadioGroup>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </>}
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={onCancel}>{t.cancel}</Button>
        {!expired && <Button type="button" className="h-11 font-semibold" disabled={!chosen || busy} onClick={() => { void submit(); }}>
          {busy ? t.signingOut : t.signOutAndContinue}
        </Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
};
