import { useEffect, useRef, useState } from 'react';
import { canMakeSmallerCopy, startSmallerCopy, type CopyJob } from '@/shared/lib/videoCopy';
import { uploadKindOf } from '@/shared/lib/uploadValidation';
import { useLatestRef } from '@/shared/lib/useLatestRef';

export interface VideoCopies {
  progress: number | null;
  whenReady: () => void;
  sendWithoutCopy: () => void;
}

const isVideo = (file: File) => file.type.startsWith('video/') || uploadKindOf(file.name) === 'video';

const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

export const useVideoCopies = (files: readonly File[], enabled: boolean, send: () => void): VideoCopies => {
  const jobs = useRef(new Map<File, CopyJob>());
  const pending = useRef(new Set<File>());
  const waiting = useRef(false);
  const [progress, setProgress] = useState<ReadonlyMap<File, number>>(new Map());
  const [shownWaiting, setShownWaiting] = useState(false);
  const filesRef = useLatestRef(files);
  const sendRef = useLatestRef(send);

  const sendNow = () => {
    waiting.current = false;
    setShownWaiting(false);
    if (filesRef.current.length) sendRef.current();
  };

  const track = (file: File, value?: number) => setProgress((current) => {
    const next = new Map(current);
    if (value === undefined) next.delete(file);
    else next.set(file, value);
    return next;
  });

  const settle = (file: File) => {
    pending.current.delete(file);
    track(file);
    if (waiting.current && !pending.current.size) sendNow();
  };
  const handlers = useLatestRef({ track, settle });

  useEffect(() => {
    jobs.current.forEach((job, file) => {
      if (files.includes(file)) return;
      jobs.current.delete(file);
      job.cancel();
    });
    if (!enabled || !canMakeSmallerCopy()) return;
    files.filter((file) => isVideo(file) && !jobs.current.has(file)).forEach((file) => {
      const job = startSmallerCopy(file, (value) => handlers.current.track(file, value));
      jobs.current.set(file, job);
      pending.current.add(file);
      void job.done.then(() => handlers.current.settle(file));
    });
  }, [files, enabled, handlers]);

  useEffect(() => {
    const running = jobs.current;
    return () => running.forEach((job) => job.cancel());
  }, []);

  return {
    progress: shownWaiting || progress.size ? average([...progress.values()]) : null,
    whenReady: () => {
      if (!pending.current.size) {
        sendRef.current();
        return;
      }
      waiting.current = true;
      setShownWaiting(true);
    },
    sendWithoutCopy: () => {
      waiting.current = false;
      jobs.current.forEach((job) => job.cancel());
      sendNow();
    },
  };
};
