import { useEffect, useRef, useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import type { CameraProblem } from '@/shared/lib/qrCamera';
import { Button } from '@/shared/ui/button';
import type { VerificationView } from '../model/verification';
import type { VerificationFlow } from '../model/verificationFlow';
import { QrCodeCanvas } from './QrCodeCanvas';
import { QrCodeScanner } from './QrCodeScanner';
import { useQrDevice } from './useQrDevice';

export const QrVerificationStep = ({ view, flow, busy, act }: {
  view: VerificationView; flow: VerificationFlow; busy: boolean; act: (task: () => Promise<void>) => Promise<void>;
}) => {
  const { translations } = useLanguage();
  const t = translations.verification;
  const { phone, camera } = useQrDevice();
  const scanFirst = phone && view.canScanQr;
  const [scanning, setScanning] = useState(scanFirst);
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [invalid, setInvalid] = useState(false);

  const showCode = () => {
    setScanning(false);
    setProblem(null);
    void act(() => flow.showQrCode(view.id));
  };
  const shownFor = useRef<string | null>(null);
  const showFirst = !scanFirst && view.weStarted && view.stage === 'ready' && view.canShowQr;
  useEffect(() => {
    if (!showFirst || shownFor.current === view.id) return;
    shownFor.current = view.id;
    void act(() => flow.showQrCode(view.id));
  }, [showFirst, act, flow, view.id]);
  const useEmoji = () => void act(() => flow.useEmoji(view.id));
  const onCode = async (bytes: Uint8ClampedArray) => {
    try {
      await flow.scanQrCode(view.id, new Uint8Array(bytes));
      return true;
    } catch {
      setInvalid(true);
      return false;
    }
  };

  const choosing = view.stage === 'ready' || view.stage === 'qr-show';
  const scanner = choosing && scanning && view.canScanQr && !problem;
  const cameraText = problem === 'denied' ? translations.qrLogin.cameraDenied
    : problem === 'missing' ? translations.qrLogin.noCamera : translations.qrLogin.cameraFailed;
  const text = view.stage === 'qr-scanned' ? t.scanned
    : view.stage === 'qr-confirm' ? t.confirmScan
      : problem && choosing ? cameraText
        : scanner ? (invalid ? t.notOurCode : cameraReady ? t.scanHint : translations.qrLogin.startingCamera)
          : view.stage === 'qr-show' ? (view.weStarted ? t.qrShowNewHint : t.qrShowHint)
            : view.weStarted && !showFirst ? t.chooseMethod : t.starting;

  return <>
    {view.stage === 'qr-scanned' && <CircleCheck aria-hidden="true" data-testid="verification-check" className="mx-auto mb-3 h-20 w-20 text-success" />}
    {scanner && <QrCodeScanner onCode={onCode} onProblem={setProblem} onReady={() => setCameraReady(true)} />}
    {!scanner && view.stage === 'qr-show' && view.qrCode && <QrCodeCanvas modules={view.qrCode} label={view.weStarted ? t.qrAltOther : t.qrAlt} />}
    <p role={invalid && scanner ? 'alert' : 'status'} className="mb-4 text-sm text-muted-foreground">{text}</p>
    <div className="mb-2 flex flex-wrap justify-end gap-2">
      {view.stage === 'qr-confirm' && <>
        <Button variant="outline" disabled={busy} onClick={() => void act(() => flow.answerQrScanned(view.id, false))}>{t.no}</Button>
        <Button disabled={busy} onClick={() => void act(() => flow.answerQrScanned(view.id, true))}>{t.yes}</Button>
      </>}
      {choosing && !scanner && view.canScanQr && camera && !problem
        && <Button variant="outline" disabled={busy} onClick={() => { setInvalid(false); setScanning(true); }}>{t.scanInstead}</Button>}
      {choosing && view.canShowQr && (scanner || !!problem || (view.weStarted && view.stage === 'ready'))
        && <Button variant="outline" disabled={busy} onClick={showCode}>{t.showInstead}</Button>}
      {choosing && (view.stage === 'qr-show' || view.weStarted) && <Button variant="outline" disabled={busy} onClick={useEmoji}>{t.useEmoji}</Button>}
    </div>
  </>;
};
