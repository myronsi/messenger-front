import { useEffect, useState } from 'react';
import { useCanScanQr } from '@/shared/hooks/useCanScanQr';

const PHONE_SHORT_SIDE_PX = 768;

export const isPhone = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  && navigator.maxTouchPoints > 0 && Math.min(window.screen.width, window.screen.height) < PHONE_SHORT_SIDE_PX;

const findCamera = async () => {
  if (!navigator.mediaDevices?.enumerateDevices) return false;
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
  return devices.some((device) => device.kind === 'videoinput');
};

export const useQrDevice = () => {
  const touch = useCanScanQr();
  const [phone] = useState(isPhone);
  const [webcam, setWebcam] = useState(false);
  useEffect(() => {
    let active = true;
    void findCamera().then((found) => { if (active) setWebcam(found); });
    return () => { active = false; };
  }, []);
  return { phone, camera: touch || webcam };
};
