import type { CopyReply } from './videoCopy.worker';
import type { SmallerCopy } from './videoCopyRule';

export interface CopyJob {
  done: Promise<SmallerCopy | null>;
  cancel: () => void;
}

const copies = new WeakMap<File, SmallerCopy>();

export const smallerCopyOf = (file: File) => copies.get(file);

export const canMakeSmallerCopy = () => typeof Worker !== 'undefined' && typeof VideoEncoder !== 'undefined' && typeof AudioEncoder !== 'undefined';

const createWorker = () => {
  try {
    return new Worker(new URL('./videoCopy.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
};

export const startSmallerCopy = (file: File, onProgress?: (fraction: number) => void): CopyJob => {
  const worker = canMakeSmallerCopy() ? createWorker() : null;
  if (!worker) return { done: Promise.resolve(null), cancel: () => undefined };
  let finish: (copy: SmallerCopy | null) => void = () => undefined;
  const done = new Promise<SmallerCopy | null>((resolve) => { finish = resolve; });
  let settled = false;
  const stop = (copy: SmallerCopy | null) => {
    if (settled) return;
    settled = true;
    worker.terminate();
    if (copy) copies.set(file, copy);
    finish(copy);
  };
  worker.onmessage = ({ data }: MessageEvent<CopyReply>) => {
    if (settled) return;
    if (data.type === 'progress') onProgress?.(Math.min(1, Math.max(0, data.progress)));
    else stop(data.type === 'done' ? data.copy : null);
  };
  worker.onerror = () => stop(null);
  worker.postMessage({ file });
  return { done, cancel: () => stop(null) };
};
