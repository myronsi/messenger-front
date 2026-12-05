import { useEffect, useRef, useState } from 'react';
import { cameraProblem, createQrBytesDecoder, openRearCamera, stopCamera, type CameraProblem, type QrBytesDecoder } from '@/shared/lib/qrCamera';
import { useLatestRef } from '@/shared/lib/useLatestRef';

const SCAN_INTERVAL_MS = 200;

const usePageVisible = () => {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
};

export const QrCodeScanner = ({ onCode, onProblem, onReady }: {
  onCode: (bytes: Uint8ClampedArray) => Promise<boolean>; onProblem: (problem: CameraProblem) => void; onReady: () => void;
}) => {
  const video = useRef<HTMLVideoElement>(null);
  const visible = usePageVisible();
  const handlers = useLatestRef({ onCode, onProblem, onReady });

  useEffect(() => {
    const element = video.current;
    if (!visible || !element) return undefined;
    let active = true;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    const scan = async (decode: QrBytesDecoder) => {
      if (!active) return;
      const bytes = await decode(element).catch(() => null);
      if (!active) return;
      if (bytes && await handlers.current.onCode(bytes)) {
        active = false;
        stopCamera(stream);
        return;
      }
      timer = window.setTimeout(() => { void scan(decode); }, SCAN_INTERVAL_MS);
    };
    const start = async () => {
      try {
        stream = await openRearCamera();
        if (!active) { stopCamera(stream); return; }
        element.srcObject = stream;
        await element.play().catch(() => undefined);
        const decode = await createQrBytesDecoder();
        if (!active) return;
        handlers.current.onReady();
        void scan(decode);
      } catch (error) {
        if (active) handlers.current.onProblem(cameraProblem(error));
      }
    };
    void start();
    return () => {
      active = false;
      window.clearTimeout(timer);
      stopCamera(stream);
      element.srcObject = null;
    };
  }, [visible, handlers]);

  return <div className="relative mx-auto mb-4 h-60 w-60 overflow-hidden rounded-lg bg-black">
    <video ref={video} data-testid="verification-camera" muted playsInline tabIndex={-1} aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
    <div aria-hidden="true" className="absolute inset-6 rounded-2xl border-4 border-white/90" />
  </div>;
};
