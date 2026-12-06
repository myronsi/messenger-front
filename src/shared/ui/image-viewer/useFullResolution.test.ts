import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setLowDataMode } from '@/shared/lib/lowDataMode';
import { useFullResolution } from './useFullResolution';

const photo = { url: '/display.webp', fullUrl: '/original.jpg', name: 'beach.jpg' };

afterEach(() => setLowDataMode(false));

describe('useFullResolution', () => {
  it('loads the original when the photo is zoomed in', () => {
    const { result, rerender } = renderHook(({ scale }) => useFullResolution(photo, scale), { initialProps: { scale: 1 } });
    expect(result.current).toBe('/display.webp');
    rerender({ scale: 2 });
    expect(result.current).toBe('/original.jpg');
  });

  it('keeps the smaller copy on zoom in low-data mode', () => {
    setLowDataMode(true);
    const { result, rerender } = renderHook(({ scale }) => useFullResolution(photo, scale), { initialProps: { scale: 1 } });
    rerender({ scale: 3 });
    expect(result.current).toBe('/display.webp');
    act(() => setLowDataMode(false));
    expect(result.current).toBe('/original.jpg');
  });
});
