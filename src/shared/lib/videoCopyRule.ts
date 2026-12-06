export const COPY_SHORT_SIDE = 720;
export const COPY_MAX_MS = 30 * 60 * 1000;
export const COPY_FROM_BITS_PER_SECOND = 3_000_000;
export const COPY_VIDEO_BITRATE = 2_000_000;
export const COPY_AUDIO_BITRATE = 96_000;
export const COPY_MAX_FRAME_RATE = 30;

export interface VideoFacts {
  width: number;
  height: number;
  durationMs: number;
  size: number;
}

export interface SmallerCopy {
  blob: Blob;
  w: number;
  h: number;
}

export const needsSmallerCopy = ({ width, height, durationMs, size }: VideoFacts) => (
  durationMs > 0 && durationMs <= COPY_MAX_MS && width > 0 && height > 0
  && (Math.min(width, height) > COPY_SHORT_SIDE || (size * 8 * 1000) / durationMs > COPY_FROM_BITS_PER_SECOND)
);

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);

export const copySize = (width: number, height: number) => {
  const scale = Math.min(1, COPY_SHORT_SIDE / Math.min(width, height));
  return { width: even(width * scale), height: even(height * scale) };
};
