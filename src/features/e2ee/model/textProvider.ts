import type { EncryptedTextProvider } from '@/shared/lib/encryptedText';
import { RuntimeNotReady } from './runtimeTypes';
import { decryptEnvelopes, encryptText, restoreRoomKeys, setChatRotation, type EnvelopeToRead, type ReadResult } from './encryptedChats';
import { keyApi } from './keyApi';
import type { SessionModule } from './runtimeLoader';

export const READ_BATCH = 50;
export const BATCHES_IN_FLIGHT = 2;

interface PendingRead {
  read: EnvelopeToRead;
  resolve: (result: ReadResult) => void;
  reject: (error: unknown) => void;
}

const localId = (matrixUserId: string) => matrixUserId.slice(1, matrixUserId.indexOf(':'));

export const createTextProvider = (load: () => Promise<SessionModule>, api: Pick<typeof keyApi, 'send' | 'getBackupKeys'> = keyApi): EncryptedTextProvider => {
  let loaded: SessionModule | null = null;
  let restoredFor: object | null = null;
  const session = async () => {
    loaded ??= await load();
    return loaded;
  };
  const ready = async () => {
    const current = await session();
    if (current.runtime.getState().status !== 'ready') throw new RuntimeNotReady();
    return current;
  };
  const restoreOnce = (current: SessionModule) => {
    const owner = current.runtime.sessionKey();
    if (!owner || restoredFor === owner) return;
    restoredFor = owner;
    void current.runtime.use((engine) => engine.status())
      .then((status) => (status.backupVersion ? restoreRoomKeys(current.runtime, api, status.backupVersion) : 0))
      .catch(() => { if (restoredFor === owner) restoredFor = null; });
  };
  const batch: PendingRead[] = [];
  let inFlight = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const decryptBatch = async (taken: PendingRead[]) => {
    try {
      const current = await session();
      if (current.runtime.getState().status !== 'ready') {
        taken.forEach(({ resolve }) => resolve({ kind: 'waiting' }));
        return;
      }
      const results = await decryptEnvelopes(current.runtime, api.send, taken.map(({ read }) => read));
      if (results.some((result) => result.kind === 'waiting')) restoreOnce(current);
      taken.forEach(({ resolve }, index) => resolve(results[index]));
    } catch (error) {
      taken.forEach(({ reject }) => reject(error));
    }
  };
  const flush = () => {
    while (inFlight < BATCHES_IN_FLIGHT && batch.length) {
      inFlight += 1;
      void decryptBatch(batch.splice(0, READ_BATCH)).finally(() => {
        inFlight -= 1;
        flush();
      });
    }
  };
  return {
    ownUserId() {
      const userId = loaded?.runtime.getState().userId;
      return userId ? localId(userId) : null;
    },
    async encrypt({ chatId, memberIds, body, content }) {
      const current = await ready();
      return encryptText(current.runtime, api.send, chatId, memberIds, { body, content });
    },
    setRotation(chatId, messages) {
      setChatRotation(chatId, messages);
    },
    read({ chatId, senderId, messageId, sentAt, envelope }) {
      return new Promise<ReadResult>((resolve, reject) => {
        batch.push({ read: { chatId, senderId, messageId, sentAt: sentAt ?? '', envelope }, resolve, reject });
        if (batch.length >= READ_BATCH) flush();
        else timer ??= setTimeout(() => {
          timer = null;
          flush();
        }, 0);
      });
    },
    subscribe(listener) {
      let stops: (() => void)[] = [];
      let closed = false;
      void session().then((current) => {
        if (closed) return;
        let status = current.runtime.getState().status;
        stops = [
          current.runtime.subscribeKeys(listener),
          current.runtime.subscribe(() => {
            const next = current.runtime.getState().status;
            if (next === status) return;
            status = next;
            listener();
          }),
        ];
      }).catch(() => undefined);
      return () => {
        closed = true;
        stops.forEach((stop) => stop());
      };
    },
  };
};
