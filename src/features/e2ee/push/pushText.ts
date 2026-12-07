import { matrixRoom, matrixUser, serverNameOf, type Envelope } from '../model/encryptedChats';
import type { DecryptResult, RoomCrypto } from '../model/roomCrypto';
import type { SessionRecords } from '../model/storeKey';
import { fitsText, POLL_MSGTYPE, QUESTION_MAX } from '@/shared/e2eePolls/pollLimits';

export const PAGE_TIMEOUT_MS = 2_000;
export const LOCK_WAIT_MS = 2_000;
export const PUSH_DECRYPT_MESSAGE = 'e2ee-push-decrypt';

export interface PushToRead {
  account: string;
  chatId: string;
  messageId: string;
  senderId: string;
  envelope: Envelope;
}

export interface PushSession {
  sessionId: string;
  userId: string;
}

export interface PushLocks {
  request<T>(name: string, options: { ifAvailable: true } | { signal: AbortSignal }, task: (lock: unknown) => Promise<T>): Promise<T>;
}

export interface PageClient {
  postMessage(message: unknown, transfer: Transferable[]): void;
}

export interface PushTextDeps {
  locks: PushLocks;
  session(account: string): Promise<PushSession | null>;
  decrypt(session: PushSession, read: PushToRead): Promise<string | null>;
  pages(): Promise<readonly PageClient[]>;
  timeoutMs?: number;
  lockWaitMs?: number;
}

const ID = /^\d+$/;

const isEnvelope = (value: unknown): value is Envelope => {
  const envelope = value as Partial<Envelope> | null;
  return !!envelope && typeof envelope === 'object' && envelope.algorithm === 'm.megolm.v1.aes-sha2'
    && typeof envelope.ciphertext === 'string' && typeof envelope.session_id === 'string'
    && typeof envelope.sender_key === 'string' && typeof envelope.device_id === 'string';
};

export const pushToRead = (data: Record<string, unknown>, account: string): PushToRead | null => {
  if (data.encrypted !== true || data.preview !== true || !account || String(data.user_id) !== account) return null;
  const [chatId, messageId, senderId] = [data.chat_id, data.message_id, data.sender_id].map((value) => String(value ?? ''));
  if (!ID.test(chatId) || !ID.test(messageId) || !senderId || !isEnvelope(data.envelope)) return null;
  const { algorithm, ciphertext, session_id: sessionId, sender_key: senderKey, device_id: deviceId } = data.envelope;
  return { account, chatId, messageId, senderId, envelope: { algorithm, ciphertext, session_id: sessionId, sender_key: senderKey, device_id: deviceId } };
};

export const pushText = async (data: Record<string, unknown>, account: string, deps: PushTextDeps): Promise<string | null> => {
  const read = pushToRead(data, account);
  if (!read) return null;
  try {
    const session = await deps.session(account);
    if (!session) return null;
    const lockName = `e2ee-crypto:${session.sessionId}`;
    const decryptOwn = async () => ({ text: await deps.decrypt(session, read).catch(() => null) });
    const own = await deps.locks.request(lockName, { ifAvailable: true }, async (lock) => (lock ? decryptOwn() : null));
    if (own) return own.text;
    const pages = await deps.pages();
    if (pages.length) return await askPages(pages, read, deps.timeoutMs ?? PAGE_TIMEOUT_MS);
    return (await waitForLock(deps.locks, lockName, deps.lockWaitMs ?? LOCK_WAIT_MS, decryptOwn)).text;
  } catch {
    return null;
  }
};

const waitForLock = async <T,>(locks: PushLocks, name: string, ms: number, task: () => Promise<T>) => {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  try {
    return await locks.request(name, { signal: stop.signal }, task);
  } finally {
    clearTimeout(timer);
  }
};

const localPart = (matrixUserId: string) => (
  matrixUserId.startsWith('@') && matrixUserId.includes(':') ? matrixUserId.slice(1, matrixUserId.indexOf(':')) : ''
);

export const ownedSession = async (records: Pick<SessionRecords, 'ids' | 'get'>, account: string): Promise<PushSession | null> => {
  const stored = await Promise.all((await records.ids()).map((id) => records.get(id)));
  const owned = stored.flatMap((record) => (record?.userId && localPart(record.userId) === account ? [{ sessionId: record.id, userId: record.userId }] : []));
  return owned.length === 1 ? owned[0] : null;
};

export const pollPushText = (content: Record<string, unknown> | undefined) => (
  content?.msgtype === POLL_MSGTYPE && fitsText(content.question, QUESTION_MAX) ? `📊 ${content.question.trim()}` : null
);

export const decryptedPushText = (result: DecryptResult) => {
  if (result.kind !== 'decrypted') return null;
  if (result.content.msgtype === POLL_MSGTYPE) return pollPushText(result.content);
  return result.content.msgtype === 'm.text' && typeof result.content.body === 'string' && result.content.body ? result.content.body : null;
};

export const decryptPushWith = async (room: Pick<RoomCrypto, 'decrypt'>, session: PushSession, read: PushToRead) => {
  const server = serverNameOf(session.userId);
  return decryptedPushText(await room.decrypt(matrixRoom(read.chatId, server), {
    sender: matrixUser(read.senderId, server), eventId: `$${read.messageId}`, sentAt: 0, content: { ...read.envelope },
  }));
};

export const askPages = (pages: readonly PageClient[], read: PushToRead, timeoutMs: number) => new Promise<string | null>((resolve) => {
  if (!pages.length) {
    resolve(null);
    return;
  }
  let left = pages.length;
  const channels: MessageChannel[] = [];
  const finish = (text: string | null) => {
    clearTimeout(timer);
    channels.forEach((channel) => channel.port1.close());
    resolve(text);
  };
  const timer = setTimeout(() => finish(null), timeoutMs);
  for (const page of pages) {
    const channel = new MessageChannel();
    channels.push(channel);
    channel.port1.onmessage = (event: MessageEvent<unknown>) => {
      const text = (event.data as { text?: unknown } | null)?.text;
      left -= 1;
      if (typeof text === 'string' && text) finish(text);
      else if (left === 0) finish(null);
    };
    page.postMessage({ type: PUSH_DECRYPT_MESSAGE, push: read }, [channel.port2]);
  }
});
