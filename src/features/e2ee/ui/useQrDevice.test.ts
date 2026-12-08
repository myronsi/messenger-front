import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPhone, useQrDevice } from './useQrDevice';

type Device = { coarse: boolean; touchPoints: number; width: number; height: number; inputs?: MediaDeviceKind[] };

const overridden: [object, string][] = [];
const override = (target: object, key: string, value: unknown) => {
  Object.defineProperty(target, key, { configurable: true, value });
  overridden.push([target, key]);
};

const useDevice = ({ coarse, touchPoints, width, height, inputs = [] }: Device) => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: coarse && query === '(pointer: coarse)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  override(navigator, 'maxTouchPoints', touchPoints);
  override(window.screen, 'width', width);
  override(window.screen, 'height', height);
  override(navigator, 'mediaDevices', { enumerateDevices: vi.fn().mockResolvedValue(inputs.map((kind) => ({ kind }))) });
};

afterEach(() => {
  vi.unstubAllGlobals();
  for (const [target, key] of overridden.splice(0)) Reflect.deleteProperty(target, key);
});

describe('isPhone', () => {
  it.each([
    ['a phone upright', { coarse: true, touchPoints: 5, width: 390, height: 844 }, true],
    ['a phone on its side', { coarse: true, touchPoints: 5, width: 844, height: 390 }, true],
    ['a tablet', { coarse: true, touchPoints: 5, width: 820, height: 1180 }, false],
    ['a laptop with a touch screen and a mouse', { coarse: false, touchPoints: 10, width: 1366, height: 768 }, false],
    ['a small window that only reports a coarse pointer', { coarse: true, touchPoints: 0, width: 390, height: 844 }, false],
  ])('%s → %s', (_, device, phone) => {
    useDevice(device);
    expect(isPhone()).toBe(phone);
  });
});

describe('useQrDevice', () => {
  it('treats a desktop with a webcam as one that can scan', async () => {
    useDevice({ coarse: false, touchPoints: 0, width: 1920, height: 1080, inputs: ['audioinput', 'videoinput'] });
    const { result } = renderHook(() => useQrDevice());
    expect(result.current.phone).toBe(false);
    await waitFor(() => expect(result.current.camera).toBe(true));
  });

  it('treats a desktop without a webcam as one that cannot scan', async () => {
    useDevice({ coarse: false, touchPoints: 0, width: 1920, height: 1080, inputs: ['audioinput'] });
    const { result } = renderHook(() => useQrDevice());
    await waitFor(() => expect(navigator.mediaDevices.enumerateDevices).toHaveBeenCalled());
    expect(result.current).toEqual({ phone: false, camera: false });
  });

  it('treats a phone as one that scans', () => {
    useDevice({ coarse: true, touchPoints: 5, width: 390, height: 844 });
    const { result } = renderHook(() => useQrDevice());
    expect(result.current).toEqual({ phone: true, camera: true });
  });
});
