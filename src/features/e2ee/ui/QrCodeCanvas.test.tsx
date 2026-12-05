import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MODULE_PX, QrCodeCanvas, QUIET_ZONE } from './QrCodeCanvas';

describe('QrCodeCanvas', () => {
  afterEach(() => vi.restoreAllMocks());

  it('draws every dark module inside a white quiet zone without smoothing', () => {
    const context = { fillRect: vi.fn(), fillStyle: '', imageSmoothingEnabled: true };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    render(<QrCodeCanvas modules={'101' + '010' + '001'} label="Verification code" />);

    const canvas = screen.getByRole('img', { name: 'Verification code' });
    const pixels = (3 + QUIET_ZONE * 2) * MODULE_PX;
    expect(canvas).toHaveAttribute('width', String(pixels));
    expect(context.imageSmoothingEnabled).toBe(false);
    expect(context.fillRect.mock.calls).toEqual([
      [0, 0, pixels, pixels],
      ...[[0, 0], [2, 0], [1, 1], [2, 2]].map(([x, y]) => [(QUIET_ZONE + x) * MODULE_PX, (QUIET_ZONE + y) * MODULE_PX, MODULE_PX, MODULE_PX]),
    ]);
  });
});
