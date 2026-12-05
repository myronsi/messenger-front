import type { EncryptedTextProvider } from '@/shared/lib/encryptedText';
import { RuntimeNotReady } from './runtimeTypes';
import { decryptEnvelope, encryptText, restoreRoomKeys, type ReadResult } from './encryptedChats';
import { frankingCommitment } from './franking';
import { keyApi } from './keyApi';
import type { SessionModule } from './runtimeLoader';

const localId = (matrixUserId: string) => matrixUserId.slice(1, matrixUserId.indexOf(':'));

const withOpenedFranking = async (result: ReadResult, commitment: string | undefined): Promise<ReadResult> => {
  if (result.kind !== 'text' || !result.frankingKey) return result;
  if (commitment && await frankingCommitment(result.frankingKey, result.text) === commitment) return result;
  const unopened = { ...result };
  delete unopened.frankingKey;
  return unopened;
};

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
  return {
    ownUserId() {
      const userId = loaded?.runtime.getState().userId;
      return userId ? localId(userId) : null;
    },
    async encrypt({ chatId, memberIds, body, content }) {
      const current = await ready();
      return encryptText(current.runtime, api.send, chatId, memberIds, { body, content });
    },
    async read({ chatId, senderId, messageId, sentAt, envelope, commitment }) {
      const current = await session();
      if (current.runtime.getState().status !== 'ready') return { kind: 'waiting' };
      const result = await decryptEnvelope(current.runtime, api.send, { chatId, senderId, messageId, sentAt: sentAt ?? '', envelope });
      if (result.kind === 'waiting') restoreOnce(current);
      return withOpenedFranking(result, commitment);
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
