import { afterEach, describe, expect, it, vi } from 'vitest';
import { THUMBNAIL_LIMIT } from '@/shared/e2eeMedia/content';
import type { EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';
import { thumbHashAspect, thumbHashToRGBA } from '@/shared/lib/thumbhash';
import { avKindOf, posterFrom, prepareAv, probeVoice, readVideoFrame } from './encryptedAv';

const RATE = 8000;
const FIXTURE_SECONDS = 2.345;

const wav = (seconds: number) => {
  const count = Math.round(seconds * RATE);
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const text = (offset: number, value: string) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + count * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, count * 2, true);
  for (let index = 0; index < count; index += 1) {
    view.setInt16(44 + index * 2, Math.round(Math.sin(index / 5) * (index / count) * 32767), true);
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
};

class WavContext {
  async decodeAudioData(data: ArrayBuffer) {
    const view = new DataView(data);
    const rate = view.getUint32(24, true);
    const samples = new Float32Array(view.getUint32(40, true) / 2).map((_, index) => view.getInt16(44 + index * 2, true) / 32768);
    return { duration: samples.length / rate, getChannelData: () => samples };
  }

  async close() {
    return undefined;
  }
}

const halves = (w: number, h: number) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const offset = (y * w + x) * 4;
      const left = x < w / 2;
      data[offset] = left ? 230 : 20;
      data[offset + 1] = 30;
      data[offset + 2] = left ? 20 : 230;
      data[offset + 3] = 255;
    }
  }
  return data;
};

const canvasFactory = ({ webp = true, size = 4096 } = {}) => () => ({
  width: 0,
  height: 0,
  getContext: () => ({
    drawImage: () => undefined,
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: halves(w, h) }),
  }),
  toBlob: (done: (blob: Blob | null) => void, type: string) => done(new Blob([new Uint8Array(size)], { type: type === 'image/webp' && !webp ? 'image/png' : type })),
}) as unknown as HTMLCanvasElement;

const decodeHash = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

describe('encrypted voice, audio and video preparation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('measures a voice message and makes 64 waveform bars from the decoded audio', async () => {
    vi.stubGlobal('AudioContext', WavContext);
    const { duration, waveform } = await probeVoice(wav(FIXTURE_SECONDS));

    expect(Math.abs(duration - FIXTURE_SECONDS * 1000)).toBeLessThanOrEqual(100);
    expect(waveform).toHaveLength(64);
    expect(waveform.every((bar) => Number.isInteger(bar) && bar >= 0 && bar <= 255)).toBe(true);
    expect(Math.max(...waveform)).toBe(255);
    expect(waveform[3]).toBeLessThan(waveform[60]);
  });

  it('declares a recorded voice message as voice with m.audio content', async () => {
    vi.stubGlobal('AudioContext', WavContext);
    const recorded = new File([wav(FIXTURE_SECONDS)], 'voice.wav', { type: 'audio/wav' });
    const av = await prepareAv(recorded, true);
    const file: EncryptedFile = { url: 'att-1', key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: 'k' }, iv: 'iv', hashes: { sha256: 'h' }, v: 'v2' };
    const content = av!.content({ file, name: recorded.name, mimetype: recorded.type, size: recorded.size }, 'not a caption', {});

    expect(av!.kind).toBe('voice');
    expect(content).toMatchObject({ msgtype: 'm.audio', body: '', 'io.messenger.voice': true });
    expect(content.info['io.messenger.waveform']).toHaveLength(64);
    expect(Math.abs((content.info.duration ?? 0) - 2345)).toBeLessThanOrEqual(100);
  });

  it('picks the declared kind from the type or, without one, the file name', () => {
    expect(avKindOf({ type: 'audio/webm', name: 'a.webm' }, true)).toBe('voice');
    expect(avKindOf({ type: 'video/mp4', name: 'clip.mp4' }, false)).toBe('video');
    expect(avKindOf({ type: '', name: 'clip.MOV' }, false)).toBe('video');
    expect(avKindOf({ type: 'audio/mpeg', name: 'song.mp3' }, false)).toBe('audio');
    expect(avKindOf({ type: '', name: 'song.flac' }, false)).toBe('audio');
    expect(avKindOf({ type: 'application/pdf', name: 'plan.pdf' }, false)).toBeNull();
  });

  it('makes a 480 px WebP poster and a ThumbHash that keeps the colours and the shape of the frame', async () => {
    const frame = await posterFrom({} as CanvasImageSource, 1920, 1080, canvasFactory());

    expect(frame).not.toBeNull();
    expect(frame!.poster).toMatchObject({ w: 480, h: 270 });
    expect(frame!.poster!.blob.type).toBe('image/webp');
    const hash = decodeHash(frame!.thumbhash!);
    expect(thumbHashAspect(hash)).toBeCloseTo(16 / 9, 0);
    const { w, h, rgba } = thumbHashToRGBA(hash);
    const pixel = (x: number) => Array.from(rgba.slice(((h >> 1) * w + x) * 4, ((h >> 1) * w + x) * 4 + 3));
    const [leftRed, , leftBlue] = pixel(1);
    const [rightRed, , rightBlue] = pixel(w - 2);
    expect(leftRed).toBeGreaterThan(leftBlue);
    expect(rightBlue).toBeGreaterThan(rightRed);
  });

  it('falls back to JPEG without WebP and drops a poster over the thumbnail limit but keeps the ThumbHash', async () => {
    const jpeg = await posterFrom({} as CanvasImageSource, 720, 1280, canvasFactory({ webp: false }));
    expect(jpeg!.poster!.blob.type).toBe('image/jpeg');
    expect(jpeg!.poster).toMatchObject({ w: 270, h: 480 });

    const big = await posterFrom({} as CanvasImageSource, 1280, 720, canvasFactory({ size: THUMBNAIL_LIMIT + 1 }));
    expect(big!.poster).toBeUndefined();
    expect(big!.thumbhash).toBeTruthy();
  });

  it('reads duration, size and a poster frame from the video element', async () => {
    let seekedTo = 0;
    const video = Object.assign(new EventTarget(), { videoWidth: 1280, videoHeight: 720, duration: 12.3, readyState: 4 });
    Object.defineProperty(video, 'currentTime', {
      set(value: number) {
        seekedTo = value;
        queueMicrotask(() => video.dispatchEvent(new Event('seeked')));
      },
    });

    const probe = await readVideoFrame(video as unknown as HTMLVideoElement, canvasFactory());

    expect(seekedTo).toBe(1);
    expect(probe).toMatchObject({ duration: 12300, w: 1280, h: 720, poster: { w: 480, h: 270 } });
    expect(probe!.thumbhash).toBeTruthy();
  });
});
