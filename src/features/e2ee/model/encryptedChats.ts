import type { components } from '@/shared/api/generated/schema';
import type { CryptoRuntime } from './cryptoRuntime';
import type { CryptoEngine } from './engine';
import type { KeyApi } from './keyApi';
import type { DecryptResult } from './roomCrypto';
import { sendKeyRequests } from './sendKeyRequests';

export type Envelope = components['schemas']['E2EEEnvelope'];

export const MEGOLM = 'm.megolm.v1.aes-sha2';
const MAX_FLUSH_ROUNDS = 20;

export interface EncryptedText {
  body: string;
  content?: Record<string, unknown>;
}

const MEDIA_TYPES = new Set(['m.file', 'm.image', 'm.video', 'm.audio', 'io.messenger.album']);

export interface EnvelopeToRead {
  chatId: string;
  senderId: string;
  messageId: string;
  sentAt: string;
  envelope: Envelope;
}

export type ReadResult = { kind: 'text'; text: string; confirmed: boolean; content?: Record<string, unknown> } | Exclude<DecryptResult, { kind: 'decrypted' }>;

type Runtime = Pick<CryptoRuntime, 'use' | 'keysChanged'>;
type Send = KeyApi['send'];

export const serverNameOf = (matrixUserId: string) => matrixUserId.slice(matrixUserId.indexOf(':') + 1);
export const matrixUser = (id: string, server: string) => `@${id}:${server}`;
export const matrixRoom = (chatId: string, server: string) => `!${chatId}:${server}`;

export const flushKeys = async (engine: CryptoEngine, send: Send) => {
  for (let round = 0; round < MAX_FLUSH_ROUNDS; round += 1) {
    const requests = await engine.outgoing();
    if (!requests.length) return;
    await sendKeyRequests(engine, send, requests);
  }
};

const isEnvelope = (value: Record<string, unknown>): value is Envelope => value.algorithm === MEGOLM
  && typeof value.ciphertext === 'string' && typeof value.session_id === 'string'
  && typeof value.sender_key === 'string' && typeof value.device_id === 'string';

export const encryptText = (runtime: Runtime, send: Send, chatId: string, memberIds: string[], text: EncryptedText) => runtime.use(
  async (engine, ownUserId) => {
    const server = serverNameOf(ownUserId);
    const users = [...new Set([ownUserId, ...memberIds.map((id) => matrixUser(id, server))])];
    const roomId = matrixRoom(chatId, server);
    await engine.trackUsers(users);
    await flushKeys(engine, send);
    const claim = await engine.missingSessions(users);
    if (claim) await sendKeyRequests(engine, send, [claim]);
    await sendKeyRequests(engine, send, await engine.shareRoomKey(roomId, users));
    const encrypted = JSON.parse(await engine.encrypt(roomId, JSON.stringify(text.content ?? { msgtype: 'm.text', body: text.body }))) as Record<string, unknown>;
    if (!isEnvelope(encrypted)) throw new Error('the crypto engine returned an unexpected envelope');
    const { algorithm, ciphertext, session_id: sessionId, sender_key: senderKey, device_id: deviceId } = encrypted;
    return { algorithm, ciphertext, session_id: sessionId, sender_key: senderKey, device_id: deviceId } satisfies Envelope;
  },
);

export const decryptEnvelope = (runtime: Runtime, send: Send, read: EnvelopeToRead) => runtime.use(
  async (engine, ownUserId): Promise<ReadResult> => {
    const server = serverNameOf(ownUserId);
    const sender = matrixUser(read.senderId, server);
    await engine.trackUsers([sender]);
    await flushKeys(engine, send);
    const result = await engine.decrypt(matrixRoom(read.chatId, server), {
      sender, eventId: `$${read.messageId}`, sentAt: Date.parse(read.sentAt) || 0, content: { ...read.envelope },
    });
    if (result.kind !== 'decrypted') return result;
    const { body, msgtype } = result.content;
    if (typeof body !== 'string' || typeof msgtype !== 'string') return { kind: 'failed' };
    if (msgtype === 'm.text') return { kind: 'text', text: body, confirmed: result.confirmed };
    return MEDIA_TYPES.has(msgtype) ? { kind: 'text', text: body, confirmed: result.confirmed, content: result.content } : { kind: 'failed' };
  },
);

export const restoreRoomKeys = async (runtime: Runtime, api: Pick<KeyApi, 'getBackupKeys'>, version: string) => {
  let from: string | undefined;
  let imported = 0;
  do {
    const page = await api.getBackupKeys(version, from);
    imported += await runtime.use((engine) => engine.importBackup(page.rooms));
    from = page.next_batch;
  } while (from);
  if (imported > 0) runtime.keysChanged();
  return imported;
};
