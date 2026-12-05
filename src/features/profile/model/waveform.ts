export { readWaveform, summarizePeaks, WAVEFORM_BARS } from '@/shared/lib/waveform';

export const clipStartAt = (pointerRatio: number, grabRatio: number, clipRatio: number) => (
  Math.min(1 - clipRatio, Math.max(0, pointerRatio - grabRatio))
);
