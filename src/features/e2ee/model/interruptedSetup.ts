import type { KeyApi } from './keyApi';
import { readStorageCheck } from './setup';
import { clearSetupMarker, readSetupMarker, writeSetupMarker, type SetupMarker } from './setupMarker';

type Api = Pick<KeyApi, 'getAccountData'>;

export const markSetupStarted = async (api: Api, userId: string, pendingKeyId: string, now = Date.now()) => {
  const marker: SetupMarker = { userId, pendingKeyId, storageCheck: await readStorageCheck(api), startedAt: now };
  writeSetupMarker(marker);
  return marker;
};

export const readInterruptedSetup = async (api: Api, userId: string): Promise<SetupMarker | null> => {
  const marker = readSetupMarker(userId);
  if (!marker) return null;
  if (await readStorageCheck(api) === marker.storageCheck) return marker;
  clearSetupMarker(userId);
  return null;
};

export class SetupLeft extends Error {
  constructor() { super('History protection settings were closed during the setup.'); }
}

export const untilLeft = <T,>(task: Promise<T>, signal: AbortSignal | undefined) => new Promise<T>((resolve, reject) => {
  if (!signal || signal.aborted) return reject(new SetupLeft());
  signal.addEventListener('abort', () => reject(new SetupLeft()), { once: true });
  task.then(resolve, reject);
});
