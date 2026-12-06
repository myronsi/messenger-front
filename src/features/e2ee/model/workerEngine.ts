import { connectRpc } from '../worker/rpc';
import type { WorkerApi } from '../worker/cryptoWorker';
import type { EngineStart, OpenedEngine } from './cryptoRuntime';

const spawn = () => {
  const worker = new Worker(new URL('../worker/cryptoWorker.ts', import.meta.url), { type: 'module', name: 'e2ee-crypto' });
  const { client, close } = connectRpc<WorkerApi>(worker);
  const crashed = new Promise<void>((resolve) => {
    worker.addEventListener('error', () => {
      close();
      resolve();
    });
  });
  client.prepare().catch(() => undefined);
  return { worker, client, close, crashed };
};

let prepared: ReturnType<typeof spawn> | null = null;

export const prepareWorkerEngine = () => {
  prepared ??= spawn();
};

export const openWorkerEngine = async (start: EngineStart): Promise<OpenedEngine> => {
  const { worker, client, close, crashed } = prepared ?? spawn();
  prepared = null;
  const stop = async () => {
    await client.close().catch(() => undefined);
    close();
    worker.terminate();
  };
  try {
    await client.start(start);
  } catch (error) {
    close();
    worker.terminate();
    throw error;
  }
  return { engine: client, stop, crashed };
};

export const webLock = async (name: string, task: () => Promise<void>, signal: AbortSignal) => {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks?.request) throw new Error('Web Locks are not available');
  await locks.request(name, { signal }, task);
};
