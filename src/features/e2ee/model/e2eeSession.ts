import { realtime } from '@/shared/api/realtime';
import { getAccessToken, subscribeToAccessToken } from '@/shared/auth/session';
import { getTokenSession } from '@/shared/auth/tokenClaims';
import { deleteIdbDatabase } from '@/shared/offline/idbBackend';
import { createCryptoRuntime } from './cryptoRuntime';
import { keyApi } from './keyApi';
import { idbSessionRecords } from './sessionRecordsIdb';
import { createStoreKeys } from './storeKey';
import { openWorkerEngine, webLock } from './workerEngine';

export const storeKeys = createStoreKeys(idbSessionRecords, deleteIdbDatabase);

export const runtime = createCryptoRuntime({ api: keyApi, storeKeys, lock: webLock, openEngine: openWorkerEngine });

let knownSession = getTokenSession(getAccessToken());

subscribeToAccessToken((token) => {
  const next = getTokenSession(token);
  const previous = knownSession;
  knownSession = next;
  if (!previous || previous === next) return;
  void runtime.stop().then(() => storeKeys.forget(previous)).catch(() => undefined);
});

export const startE2eeSession = () => {
  const sessionId = getTokenSession(getAccessToken());
  if (!sessionId) return () => undefined;
  knownSession = sessionId;
  runtime.start(sessionId);
  const stopRealtime = realtime.subscribe({
    onOpen: () => runtime.requestSync(),
    onEvent: (event) => { if (event.type === 'e2ee_sync') runtime.requestSync(); },
  });
  return () => {
    stopRealtime();
    void runtime.stop();
  };
};
