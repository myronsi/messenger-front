import { apiClient } from '@/shared/api/client';
import { realtime } from '@/shared/api/realtime';
import { endSession, getAccessToken, subscribeToAccessToken } from '@/shared/auth/session';
import { getTokenSession } from '@/shared/auth/tokenClaims';
import { deleteIdbDatabase } from '@/shared/offline/idbBackend';
import { createCryptoRuntime } from './cryptoRuntime';
import { forgetDecryptedFor } from './decryptedEvents';
import { storedHistoryMarks } from './historyMarks';
import { createHistorySharing } from './historySharing';
import { historySharingApi, joinLineOf } from './historySharingApi';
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

type HistoryProgress = (chatId: string, percent: number) => void;

const progressListeners = new Set<HistoryProgress>();
const ownLocalId = () => {
  const { userId } = runtime.getState();
  if (!userId) return null;
  return userId.startsWith('@') ? userId.slice(1, userId.indexOf(':')) : userId;
};

export const historySharing = createHistorySharing({
  runtime,
  send: keyApi.send,
  api: historySharingApi,
  marks: storedHistoryMarks(ownLocalId),
  ownId: ownLocalId,
  now: () => Date.now(),
  onProgress: (chatId, percent) => progressListeners.forEach((listener) => listener(chatId, percent)),
  onTooLarge: (size) => console.warn(`E2EE history bundle not sent: ${size} bytes is over the 100 MiB limit`),
});

export const subscribeHistoryProgress = (listener: HistoryProgress) => {
  progressListeners.add(listener);
  return () => { progressListeners.delete(listener); };
};

const quietly = (task: Promise<unknown>) => { void task.catch(() => undefined); };

const receiveHistory = () => quietly(historySharing.receive().then((imported) => { if (imported > 0) runtime.keysChanged(); }));

const followHistory = () => {
  let readyFor: string | null = null;
  const onState = () => {
    const { status, userId } = runtime.getState();
    if (status === 'ready' && userId && readyFor !== userId) {
      readyFor = userId;
      quietly(historySharing.catchUp().then(receiveHistory));
    } else if (!userId && readyFor) {
      readyFor = null;
      historySharing.reset();
    }
  };
  const stopState = runtime.subscribe(onState);
  const stopKeys = runtime.subscribeKeys(receiveHistory);
  onState();
  return () => {
    stopState();
    stopKeys();
  };
};

let knownSession = getTokenSession(getAccessToken());
let wanted = 0;
let switching = Promise.resolve();
let switches = 0;

const follow = () => {
  if (wanted > 0 && knownSession) runtime.start(knownSession);
};

subscribeToAccessToken((token) => {
  const next = getTokenSession(token);
  const previous = knownSession;
  if (previous === next) return;
  knownSession = next;
  if (!previous && switches === 0) {
    follow();
    return;
  }
  switches += 1;
  switching = switching
    .then(() => (previous ? runtime.stop().then(() => storeKeys.forget(previous)) : undefined))
    .catch(() => undefined)
    .then(() => {
      switches -= 1;
      if (knownSession === next) follow();
    });
});

export const startE2eeSession = () => {
  wanted += 1;
  knownSession = getTokenSession(getAccessToken());
  follow();
  const stopVerification = verificationFlow.start();
  const stopHistory = followHistory();
  const stopRealtime = realtime.subscribe({
    onOpen: () => runtime.requestSync(),
    onEvent: (event) => {
      forgetDecryptedFor(event);
      if (event.type === 'e2ee_sync') runtime.requestSync();
      if (event.type === 'message') {
        const line = joinLineOf(event.data.message);
        if (line) quietly(historySharing.handleLine(line));
      }
      if (event.type === 'group_history_requested' && event.chat_id) quietly(historySharing.answerRequests(event.chat_id, [event.data.user_id]));
    },
  });
  return () => {
    wanted -= 1;
    stopHistory();
    stopRealtime();
    stopVerification();
    void runtime.stop();
  };
};
