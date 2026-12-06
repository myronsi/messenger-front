import {
  audioContent, THUMBNAIL_LIMIT, videoContent, voiceContent, WAVEFORM_BARS, type FileSource, type MediaContent, type MediaKind,
} from '@/shared/e2eeMedia/content';
import { MAX_THUMBHASH_SIDE, rgbaToThumbHash, thumbHashBase64 } from '@/shared/lib/thumbhash';
import { smallerCopyOf } from '@/shared/lib/videoCopy';
import { readWaveform } from '@/shared/lib/waveform';
import type { EncryptedItem } from './encryptedItem';

export interface Poster {
  blob: Blob;
  w: number;
  h: number;
}

export type AvKind = Extract<MediaKind, 'voice' | 'audio' | 'video'>;

export interface VideoProbe {
  duration: number;
  w: number;
  h: number;
  poster?: Poster;
  thumbhash?: string;
}

type CreateCanvas = () => HTMLCanvasElement;

const POSTER_SIDE = 480;
const POSTER_QUALITY = 0.8;
const PROBE_TIMEOUT_MS = 15_000;
const FLAT_BAR = 77;
const AUDIO_NAME = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|weba)$/i;
const VIDEO_NAME = /\.(mp4|m4v|mov|webm|mkv|3gp)$/i;

export const toMs = (seconds: number) => (Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0);

export const waveformBytes = (peaks: readonly number[]) => Array.from(
  { length: WAVEFORM_BARS }, (_, bar) => Math.round(Math.min(1, Math.max(0, peaks[bar] ?? 0)) * 255),
);

export const avKindOf = (file: Pick<File, 'type' | 'name'>, voice: boolean): AvKind | null => {
  if (voice) return 'voice';
  if (file.type.startsWith('video/') || (!file.type && VIDEO_NAME.test(file.name))) return 'video';
  if (file.type.startsWith('audio/') || (!file.type && AUDIO_NAME.test(file.name))) return 'audio';
  return null;
};

const fitInside = (w: number, h: number, side: number) => {
  const scale = Math.min(1, side / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
};

const canvasBlob = (canvas: HTMLCanvasElement, type: string) => new Promise<Blob | null>((resolve) => {
  canvas.toBlob((blob) => resolve(blob), type, POSTER_QUALITY);
});

export const posterFrom = async (source: CanvasImageSource, width: number, height: number, createCanvas: CreateCanvas = () => document.createElement('canvas')) => {
  const size = fitInside(width, height, POSTER_SIDE);
  const canvas = createCanvas();
  canvas.width = size.w;
  canvas.height = size.h;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(source, 0, 0, size.w, size.h);
  let blob = await canvasBlob(canvas, 'image/webp');
  if (blob && blob.type !== 'image/webp') blob = await canvasBlob(canvas, 'image/jpeg');
  const poster = blob && blob.size <= THUMBNAIL_LIMIT ? { blob, w: size.w, h: size.h } : undefined;
  const small = fitInside(width, height, MAX_THUMBHASH_SIDE);
  const tiny = createCanvas();
  tiny.width = small.w;
  tiny.height = small.h;
  const tinyContext = tiny.getContext('2d');
  let thumbhash: string | undefined;
  if (tinyContext) {
    tinyContext.drawImage(source, 0, 0, small.w, small.h);
    thumbhash = thumbHashBase64(rgbaToThumbHash(small.w, small.h, tinyContext.getImageData(0, 0, small.w, small.h).data));
  }
  return { poster, thumbhash };
};

const withElement = <T>(tag: 'audio' | 'video', file: Blob, read: (element: HTMLMediaElement) => Promise<T | null>) => new Promise<T | null>((resolve) => {
  const url = URL.createObjectURL(file);
  const element = document.createElement(tag);
  element.preload = 'metadata';
  element.muted = true;
  if (element instanceof HTMLVideoElement) element.playsInline = true;
  let settled = false;
  const finish = (value: T | null) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    element.removeAttribute('src');
    element.load();
    URL.revokeObjectURL(url);
    resolve(value);
  };
  const timer = setTimeout(() => finish(null), PROBE_TIMEOUT_MS);
  element.addEventListener('error', () => finish(null), { once: true });
  element.addEventListener('loadedmetadata', () => { read(element).then(finish, () => finish(null)); }, { once: true });
  element.src = url;
});

const once = (element: HTMLMediaElement, event: string) => new Promise<void>((resolve) => {
  element.addEventListener(event, () => resolve(), { once: true });
});

export const readVideoFrame = async (video: HTMLVideoElement, createCanvas?: CreateCanvas): Promise<VideoProbe | null> => {
  const { videoWidth: w, videoHeight: h, duration } = video;
  if (!w || !h) return null;
  const at = Number.isFinite(duration) && duration > 0 ? Math.min(1, duration / 10) : 0;
  const ready = at > 0 ? once(video, 'seeked') : video.readyState >= 2 ? Promise.resolve() : once(video, 'loadeddata');
  if (at > 0) video.currentTime = at;
  await ready;
  const frame = await posterFrom(video, w, h, createCanvas).catch(() => null);
  return { duration: toMs(duration), w, h, ...(frame?.poster ? { poster: frame.poster } : {}), ...(frame?.thumbhash ? { thumbhash: frame.thumbhash } : {}) };
};

export const probeVideo = (file: Blob) => withElement('video', file, (element) => readVideoFrame(element as HTMLVideoElement));

export const probeDuration = (file: Blob) => withElement('audio', file, async (element) => toMs(element.duration));

export const probeVoice = async (file: Blob) => {
  const decoded = await readWaveform(file, WAVEFORM_BARS);
  if (decoded) return { duration: toMs(decoded.duration), waveform: waveformBytes(decoded.peaks) };
  return { duration: (await probeDuration(file)) ?? 0, waveform: Array<number>(WAVEFORM_BARS).fill(FLAT_BAR) };
};

const plainVideo = (source: FileSource, caption: string): MediaContent => ({
  msgtype: 'm.video', body: caption, file: source.file, info: { mimetype: source.mimetype, size: source.size, 'io.messenger.filename': source.name },
});

export const prepareAv = async (file: File, voice: boolean): Promise<EncryptedItem | null> => {
  const kind = avKindOf(file, voice);
  if (kind === 'voice') {
    const measured = await probeVoice(file);
    return { kind, parts: [], content: (source) => voiceContent({ ...source, ...measured }) };
  }
  if (kind === 'audio') {
    const duration = await probeDuration(file);
    return { kind, parts: [], content: (source, caption) => audioContent({ ...source, ...(duration ? { duration } : {}) }, caption) };
  }
  if (kind === 'video') {
    const video = await probeVideo(file);
    if (!video) return { kind, parts: [], content: plainVideo };
    const copy = smallerCopyOf(file);
    return {
      kind,
      parts: [...(video.poster ? [{ part: 'thumbnail' as const, ...video.poster }] : []), ...(copy ? [{ part: 'display' as const, ...copy }] : [])],
      content: (source, caption, parts) => videoContent({
        ...source, w: video.w, h: video.h, duration: video.duration,
        ...(parts.thumbnail ? { thumbnail: parts.thumbnail } : {}), ...(parts.display ? { display: parts.display } : {}),
        ...(video.thumbhash ? { thumbhash: video.thumbhash } : {}),
      }, caption),
    };
  }
  return null;
};
