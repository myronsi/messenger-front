import { useEffect, useState, useSyncExternalStore } from 'react';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import { loadE2eeSession } from './runtimeLoader';
import type { VerificationFlow } from './verificationFlow';
import type { VerificationView } from './verification';

const NONE: VerificationView[] = [];
const noSubscription = () => () => undefined;

export const useVerifications = () => {
  const [flow, setFlow] = useState<VerificationFlow | null>(null);
  useEffect(() => {
    if (!isE2eeEnabled()) return undefined;
    let active = true;
    void loadE2eeSession().then((loaded) => { if (active) setFlow(loaded.verificationFlow); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const views = useSyncExternalStore(flow ? flow.subscribe : noSubscription, () => flow?.current() ?? NONE);
  return { flow, views };
};

export const isFinished = (view: VerificationView) => view.stage === 'done' || view.stage === 'cancelled';

export const localUserId = (matrixUserId: string) => matrixUserId.slice(1, matrixUserId.indexOf(':'));

const QR_STAGES = new Set(['ready', 'qr-show', 'qr-confirm', 'qr-scanned']);

export const isQrStep = (view: VerificationView) => view.own && QR_STAGES.has(view.stage) && (view.stage !== 'ready' || view.canShowQr || view.canScanQr);
