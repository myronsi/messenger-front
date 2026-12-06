import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useVideoCopies } from './useVideoCopies';

interface FakeJob {
  file: File;
  progress?: (fraction: number) => void;
  finish: (copy: null) => void;
  cancel: ReturnType<typeof vi.fn>;
}

const jobs = vi.hoisted(() => [] as FakeJob[]);
const encoder = vi.hoisted(() => ({ available: true }));

vi.mock('@/shared/lib/videoCopy', () => ({
  canMakeSmallerCopy: () => encoder.available,
  startSmallerCopy: (file: File, progress?: (fraction: number) => void) => {
    let finish: (copy: null) => void = () => undefined;
    const done = new Promise<null>((resolve) => { finish = resolve; });
    const job: FakeJob = { file, progress, finish, cancel: vi.fn(() => finish(null)) };
    jobs.push(job);
    return { done, cancel: job.cancel };
  },
}));

const clip = new File(['video'], 'clip.mp4', { type: 'video/mp4' });
const photo = new File(['photo'], 'photo.jpg', { type: 'image/jpeg' });

const renderCopies = (files: File[], encrypted = true) => {
  const send = vi.fn();
  const hook = renderHook(({ list }) => useVideoCopies(list, encrypted, send), { initialProps: { list: files } });
  return { ...hook, send };
};

beforeEach(() => {
  jobs.length = 0;
  encoder.available = true;
});

describe('useVideoCopies', () => {
  it('starts a smaller copy for each video in an encrypted chat only', () => {
    renderCopies([clip, photo]);
    expect(jobs.map((job) => job.file)).toEqual([clip]);
    renderCopies([clip], false);
    expect(jobs).toHaveLength(1);
  });

  it('sends at once when no copy is being made', () => {
    encoder.available = false;
    const { result, send } = renderCopies([clip]);
    act(() => result.current.whenReady());
    expect(send).toHaveBeenCalledOnce();
    expect(result.current.progress).toBeNull();
  });

  it('shows progress while the copy is made and sends when it is ready', async () => {
    const { result, send } = renderCopies([clip]);
    act(() => jobs[0].progress?.(0.4));
    expect(result.current.progress).toBeCloseTo(0.4);
    act(() => result.current.whenReady());
    expect(send).not.toHaveBeenCalled();
    await act(async () => jobs[0].finish(null));
    expect(send).toHaveBeenCalledOnce();
    expect(result.current.progress).toBeNull();
  });

  it('sends without the smaller copy at once and stops the encoder', async () => {
    const { result, send } = renderCopies([clip]);
    act(() => result.current.whenReady());
    expect(result.current.progress).toBe(0);
    await act(async () => result.current.sendWithoutCopy());
    expect(jobs[0].cancel).toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
  });

  it('stops the encoder when the video is removed, and does not send what is left behind the user', async () => {
    const { rerender, send } = renderCopies([clip, photo]);
    await act(async () => rerender({ list: [photo] }));
    expect(jobs[0].cancel).toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
