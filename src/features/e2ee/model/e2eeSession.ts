import { apiClient } from '@/shared/api/client';
import { realtime } from '@/shared/api/realtime';
import { endSession, getAccessToken, subscribeToAccessToken } from '@/shared/auth/session';
import { getTokenSession } from '@/shared/auth/tokenClaims';
import { deleteIdbDatabase } from '@/shared/offline/idbBackend';
import { createCryptoRuntime } from './cryptoRuntime';
import { keyApi } from './keyApi';
import { idbSessionRecords } from './sessionRecordsIdb';
import { createStoreKeys } from './storeKey';
import { createVerificationFlow } from './verificationFlow';
import { openWorkerEngine, prepareWorkerEngine, webLock } from './workerEngine';

export const storeKeys = createStoreKeys(idbSessionRecords, deleteIdbDatabase);

const signOutLostDevice = async (sessionId: string) => {
  if (getTokenSession(getAccessToken()) !== sessionId) return;
  await apiClient.POST('/auth/logout').catch(() => undefined);
  endSession();
};

export const runtime = createCryptoRuntime({
  api: keyApi, storeKeys, lock: webLock, openEngine: openWorkerEngine, prepareEngine: prepareWorkerEngine,
  onDeviceLost: (sessionId) => { void signOutLostDevice(sessionId); },
});

export const verificationFlow = createVerificationFlow(runtime, keyApi);

let knownSession = getTokenSession(getAccessToken());
let wanted = 0;
let switching = Promise.resolve();

const follow = () => {
  if (wanted > 0 && knownSession) runtime.start(knownSession);
};

subscribeToAccessToken((token) => {
  const next = getTokenSession(token);
  const previous = knownSession;
  if (previous === next) return;
  knownSession = next;
  if (!previous) {
    follow();
    return;
  }
  switching = switching
    .then(() => runtime.stop())
    .then(() => storeKeys.forget(previous))
    .catch(() => undefined)
    .then(() => { if (knownSession === next) follow(); });
});

export const startE2eeSession = () => {
  wanted += 1;
  knownSession = getTokenSession(getAccessToken());
  follow();
  const stopVerification = verificationFlow.start();
  const stopRealtime = realtime.subscribe({
    onOpen: () => runtime.requestSync(),
    onEvent: (event) => { if (event.type === 'e2ee_sync') runtime.requestSync(); },
  });
  return () => {
    wanted -= 1;
    stopRealtime();
    stopVerification();
    void runtime.stop();
  };
};
