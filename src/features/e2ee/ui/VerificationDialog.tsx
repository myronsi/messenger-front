import { useEffect, useRef, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { useGetUserByIdQuery } from '@/entities/user';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useOpenEncryptionSetup } from '@/shared/lib/useOpenEncryptionSetup';
import { Button } from '@/shared/ui/button';
import { ModalSurface } from '@/shared/ui/ModalSurface';
import type { VerificationView } from '../model/verification';
import type { VerificationFlow } from '../model/verificationFlow';
import { useProtection } from '../model/useProtection';
import { isFinished, isQrStep, localUserId, useVerifications } from '../model/useVerifications';
import { QrVerificationStep } from './QrVerificationStep';

const MISMATCH = 'm.mismatched_sas';
const QR_MISMATCH = 'm.key_mismatch';

type Texts = ReturnType<typeof useLanguage>['translations']['verification'];

const cancelledText = (t: Texts, view: VerificationView) => {
  if (view.cancelCode === MISMATCH) return t.mismatch;
  if (view.cancelCode === QR_MISMATCH) return t.qrMismatch;
  return view.cancelledByUs && view.cancelCode !== 'm.timeout' ? t.cancelled : t.cancelledOther;
};

const usePeerName = (view: VerificationView) => {
  const id = localUserId(view.userId);
  const { data } = useGetUserByIdQuery(id, { skip: view.own || !id });
  const handle = data?.username ? `@${data.username}` : '';
  if (data?.display_name && handle) return `${data.display_name} (${handle})`;
  return data?.display_name || handle || id;
};

const VerificationPanel = ({ view, siblings, flow, onClose }: {
  view: VerificationView; siblings: VerificationView[]; flow: VerificationFlow; onClose: () => void;
}) => {
  const t = useLanguage().translations.verification;
  const openSetup = useOpenEncryptionSetup();
  const name = usePeerName(view);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const verifiedHere = view.own && view.weStarted && view.stage === 'done';
  const protection = useProtection(verifiedHere);
  const fill = (text: string) => text.replace('{user}', name).replace('{device}', view.deviceId?.slice(0, 8) ?? '');

  const act = async (task: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch {
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => act(async () => { await Promise.all([view, ...siblings].map((item) => flow.cancel(item.id))); });
  const finished = isFinished(view);
  const qrStep = isQrStep(view);
  const incoming = !view.weStarted && view.stage === 'requested';
  const otherWay = view.own && view.weStarted && !finished && view.stage !== 'emoji' && view.stage !== 'confirmed';
  const title = view.own
    ? view.weStarted ? t.ownTitle : t.incomingOwnTitle
    : fill(view.weStarted ? t.userTitle : t.incomingUserTitle);

  const text = view.stage === 'done' ? (view.own ? (view.weStarted ? t.doneOwn : t.doneOtherOwn) : fill(t.doneUser))
    : view.stage === 'cancelled' ? cancelledText(t, view)
      : view.stage === 'emoji' ? t.compareHint
        : view.stage === 'confirmed' ? t.waitingConfirm
          : view.stage === 'ready' ? t.starting
            : incoming ? fill(view.own ? t.incomingOwn : t.incomingUser)
              : view.own ? t.waitingOwn : fill(t.waitingUser);

  return <ModalSurface label={title} onDismiss={() => { if (!finished) void cancel(); onClose(); }}
    className="fixed inset-0 z-11002 flex animate-fade-in items-center justify-center bg-background/80 p-4 backdrop-blur-xs">
    <div data-testid="verification-dialog"
      className="motion-panel-in max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-lg">
      <div aria-hidden="true" className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
        <ShieldCheck className="h-5 w-5" />
      </div>
      <h3 className="mb-3 text-lg font-semibold leading-snug tracking-tight">{title}</h3>
      {qrStep ? <QrVerificationStep view={view} flow={flow} busy={busy} act={act} />
        : <p role="status" className="mb-4 text-sm text-muted-foreground">{text}</p>}
      {verifiedHere && protection === 'finishing' && <p data-testid="verification-finishing" role="status"
        className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" />{t.finishing}
      </p>}
      {verifiedHere && protection === 'on' && <p data-testid="verification-finished" role="status" className="mb-4 text-sm text-muted-foreground">{t.finished}</p>}
      {view.stage === 'emoji' && view.emoji && <ol data-testid="verification-emoji" className="mb-4 grid grid-cols-4 gap-2 sm:grid-cols-7">
        {view.emoji.map((item, index) => <li key={`${index}-${item.description}`} className="flex flex-col items-center gap-1 text-center">
          <span aria-hidden="true" className="text-3xl leading-none">{item.symbol}</span>
          <span className="text-[11px] text-muted-foreground">{item.description}</span>
        </li>)}
      </ol>}
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {finished && <Button onClick={onClose}>{t.close}</Button>}
        {incoming && <>
          <Button variant="outline" disabled={busy} onClick={() => { void cancel(); onClose(); }}>{view.own ? t.notMe : t.decline}</Button>
          <Button disabled={busy} onClick={() => void act(() => flow.accept(view.id))}>{view.own ? t.approve : t.accept}</Button>
        </>}
        {view.stage === 'emoji' && <>
          <Button variant="outline" disabled={busy} onClick={() => void cancel()}>{t.noMatch}</Button>
          <Button disabled={busy} onClick={() => void act(() => flow.confirm(view.id))}>{t.match}</Button>
        </>}
        {otherWay && <Button variant="ghost" disabled={busy} onClick={() => { void cancel(); onClose(); openSetup(); }}>{t.tryAnotherWay}</Button>}
        {!finished && !incoming && view.stage !== 'emoji' && view.stage !== 'qr-confirm' && <Button variant="outline" disabled={busy} onClick={() => void cancel()}>{t.cancel}</Button>}
      </div>
    </div>
  </ModalSurface>;
};

export const VerificationDialog = () => {
  const { flow, views } = useVerifications();
  const seen = useRef(new Set<string>());
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    views.forEach((view) => { if (!isFinished(view)) seen.current.add(view.id); });
  }, [views]);

  const open = views.filter((view) => !closed.has(view.id));
  const replaced = (view: VerificationView) => view.stage === 'cancelled' && view.weStarted && !view.own
    && views.some((other) => other.id !== view.id && other.userId === view.userId && other.weStarted && other.stage !== 'cancelled');
  const shown = open.find((view) => !isFinished(view)) ?? open.find((view) => seen.current.has(view.id) && !replaced(view));
  if (!flow || !shown) return null;
  const siblings = shown.weStarted && !shown.own
    ? views.filter((view) => view.id !== shown.id && view.userId === shown.userId && view.weStarted && !isFinished(view)) : [];
  const close = () => setClosed((current) => new Set([...current, shown.id, ...siblings.map((view) => view.id)]));
  return <VerificationPanel key={shown.id} view={shown} siblings={siblings} flow={flow} onClose={close} />;
};
