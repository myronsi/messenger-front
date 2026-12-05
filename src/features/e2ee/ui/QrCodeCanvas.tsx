import { useEffect, useRef } from 'react';

export const QUIET_ZONE = 4;
export const MODULE_PX = 6;

export const QrCodeCanvas = ({ modules, label }: { modules: string; label: string }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const side = Math.round(Math.sqrt(modules.length));
  const pixels = (side + QUIET_ZONE * 2) * MODULE_PX;

  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.imageSmoothingEnabled = false;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, pixels, pixels);
    context.fillStyle = '#000000';
    for (let index = 0; index < side * side; index += 1) {
      if (modules[index] !== '1') continue;
      context.fillRect((QUIET_ZONE + (index % side)) * MODULE_PX, (QUIET_ZONE + Math.floor(index / side)) * MODULE_PX, MODULE_PX, MODULE_PX);
    }
  }, [modules, side, pixels]);

  return <canvas ref={canvas} role="img" aria-label={label} data-testid="verification-qr" width={pixels} height={pixels}
    className="mx-auto mb-4 block h-60 w-60 rounded-lg [image-rendering:pixelated]" />;
};
