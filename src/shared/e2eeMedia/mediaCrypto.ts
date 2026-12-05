import { DamagedFile, decryptFile, encryptFile, type EncryptedFileInfo } from './encryptedFile';

export interface EncryptedBlob {
  ciphertext: Blob;
  info: EncryptedFileInfo;
}

type Reply = { id: number; progress?: number; result?: unknown; error?: 'damaged' | 'failed' };

let worker: Worker | null | undefined;
let sequence = 0;

const mediaWorker = () => {
  if (worker !== undefined) return worker;
  try {
    worker = typeof Worker !== 'undefined' ? new Worker(new URL('./mediaWorker.ts', import.meta.url), { type: 'module' }) : null;
    worker?.addEventListener('error', () => { worker = null; });
  } catch {
    worker = null;
  }
  return worker;
};

const inWorker = <T>(target: Worker, message: Record<string, unknown>, onProgress?: (done: number) => void) => new Promise<T>((resolve, reject) => {
  const id = ++sequence;
  const onMessage = (event: MessageEvent<Reply>) => {
    if (event.data?.id !== id) return;
    if (event.data.progress !== undefined) {
      onProgress?.(event.data.progress);
      return;
    }
    target.removeEventListener('message', onMessage);
    if (event.data.error) reject(event.data.error === 'damaged' ? new DamagedFile() : new Error('media worker failed'));
    else resolve(event.data.result as T);
  };
  target.addEventListener('message', onMessage);
  target.postMessage({ id, ...message });
});

export const encryptMedia = (blob: Blob, onProgress?: (done: number) => void): Promise<EncryptedBlob> => {
  const target = mediaWorker();
  return target ? inWorker<EncryptedBlob>(target, { op: 'encrypt', blob }, onProgress) : encryptFile(blob, onProgress);
};

export const decryptMedia = (ciphertext: Blob, info: EncryptedFileInfo, type = 'application/octet-stream'): Promise<Blob> => {
  const target = mediaWorker();
  return target ? inWorker<Blob>(target, { op: 'decrypt', blob: ciphertext, info, type }) : decryptFile(ciphertext, info, type);
};

export const resetMediaWorker = () => {
  worker?.terminate();
  worker = undefined;
};
