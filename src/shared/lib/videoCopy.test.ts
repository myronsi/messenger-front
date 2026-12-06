import { afterEach, describe, expect, it, vi } from 'vitest';
import { canMakeSmallerCopy, smallerCopyOf, startSmallerCopy } from './videoCopy';
import { copySize, needsSmallerCopy } from './videoCopyRule';

const MINUTE = 60_000;
const megabits = (mbit: number, ms: number) => (mbit * 1_000_000 * (ms / 1000)) / 8;

class FakeWorker {
  static last: FakeWorker | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  posted: unknown[] = [];
  terminated = false;
  constructor() { FakeWorker.last = this; }
  postMessage(message: unknown) { this.posted.push(message); }
  terminate() { this.terminated = true; }
  reply(data: unknown) { this.onmessage?.({ data }); }
}

const withEncoders = () => {
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('VideoEncoder', class {});
  vi.stubGlobal('AudioEncoder', class {});
};

afterEach(() => {
  vi.unstubAllGlobals();
  FakeWorker.last = null;
});

describe('which videos get a smaller copy', () => {
  it('copies 1080p at 8 Mbit/s, but not 720p at 2 Mbit/s or anything over 30 minutes', () => {
    expect(needsSmallerCopy({ width: 1920, height: 1080, durationMs: MINUTE, size: megabits(8, MINUTE) })).toBe(true);
    expect(needsSmallerCopy({ width: 1280, height: 720, durationMs: MINUTE, size: megabits(2, MINUTE) })).toBe(false);
    expect(needsSmallerCopy({ width: 1920, height: 1080, durationMs: 30 * MINUTE + 1000, size: megabits(8, 30 * MINUTE) })).toBe(false);
    expect(needsSmallerCopy({ width: 1280, height: 720, durationMs: MINUTE, size: megabits(5, MINUTE) })).toBe(true);
    expect(needsSmallerCopy({ width: 1080, height: 1920, durationMs: 0, size: 1 })).toBe(false);
  });

  it('scales the short side to 720 px with even sides, keeping portrait videos upright', () => {
    expect(copySize(1920, 1080)).toEqual({ width: 1280, height: 720 });
    expect(copySize(1080, 1920)).toEqual({ width: 720, height: 1280 });
    expect(copySize(1280, 720)).toEqual({ width: 1280, height: 720 });
    expect(copySize(1918, 1081)).toEqual({ width: 1278, height: 720 });
  });
});

describe('making the copy in a worker', () => {
  it('reports progress and keeps the finished copy with the picked file', async () => {
    withEncoders();
    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' });
    const progress: number[] = [];
    const job = startSmallerCopy(file, (value) => progress.push(value));
    const worker = FakeWorker.last!;
    expect(worker.posted).toEqual([{ file }]);
    worker.reply({ type: 'progress', progress: 0.5 });
    const copy = { blob: new Blob(['small'], { type: 'video/mp4' }), w: 1280, h: 720 };
    worker.reply({ type: 'done', copy });
    await expect(job.done).resolves.toBe(copy);
    expect(progress).toEqual([0.5]);
    expect(smallerCopyOf(file)).toBe(copy);
    expect(worker.terminated).toBe(true);
  });

  it('stops the encoder at once when cancelled, and keeps no copy', async () => {
    withEncoders();
    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' });
    const job = startSmallerCopy(file);
    job.cancel();
    expect(FakeWorker.last!.terminated).toBe(true);
    await expect(job.done).resolves.toBeNull();
    FakeWorker.last!.reply({ type: 'done', copy: { blob: new Blob(['late']), w: 2, h: 2 } });
    expect(smallerCopyOf(file)).toBeUndefined();
  });

  it('sends the video without a copy, silently, when the browser has no encoder or the worker skips it', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('VideoEncoder', undefined);
    expect(canMakeSmallerCopy()).toBe(false);
    await expect(startSmallerCopy(new File(['v'], 'a.mp4')).done).resolves.toBeNull();
    expect(FakeWorker.last).toBeNull();

    withEncoders();
    const job = startSmallerCopy(new File(['v'], 'b.mp4'));
    FakeWorker.last!.reply({ type: 'skip' });
    await expect(job.done).resolves.toBeNull();
  });
});
