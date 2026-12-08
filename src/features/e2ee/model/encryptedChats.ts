import type { components } from '@/shared/api/generated/schema';
import { POLL_MSGTYPE } from '@/shared/e2eePolls';
import { IMPORT_HEADER_MSGTYPE } from '@/shared/lib/importHeader';
import type { CryptoRuntime } from './cryptoRuntime';
import type { CryptoEngine } from './engine';
import type { KeyApi } from './keyApi';
import type { DecryptResult } from './roomCrypto';
import { canonicalJson } from '@/shared/lib/canonicalJson';
import { createFrankingKey, FRANKING_FIELD, frankingCommitment, isFrankingKey } from './franking';
import { sendRoomKeyShares } from './roomKeyShares';
import { sendKeyRequests } from './sendKeyRequests';

export type Envelope = components['schemas']['E2EEEnvelope'];

export const MEGOLM = 'm.megolm.v1.aes-sha2';
const MAX_FLUSH_ROUNDS = 20;

export interface EncryptedText {
  body: string;
  content?: Record<string, unknown>;
}

const CONTENT_TYPES = new Set([
  'm.file', 'm.image', 'm.video', 'm.audio', 'io.messenger.album', POLL_MSGTYPE, 'm.location', 'io.messenger.sticker', 'io.messenger.contact', 'io.messenger.reaction',
]);

export interface EnvelopeToRead {
  chatId: string;
  senderId: string;
  messageId: string;
  sentAt: string;
  envelope: Envelope;
}

export interface SealedText {
  envelope: Envelope;
  frankingKey: string;
  frankingCommitment: string;
}

export type ReadResult = {
  kind: 'text'; text: string; confirmed: boolean; frankingKey?: string; frankingCommitment?: string; content?: Record<string, unknown>; header?: Record<string, unknown>;
} | Exclude<DecryptResult, { kind: 'decrypted' }>;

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

const rotations = new Map<string, number>();

export const setChatRotation = (chatId: string, messages: number | null) => {
  if (messages && messages > 0) rotations.set(chatId, Math.ceil(messages));
  else rotations.delete(chatId);
};

const isEnvelope = (value: Record<string, unknown>): value is Envelope => value.algorithm === MEGOLM
  && typeof value.ciphertext === 'string' && typeof value.session_id === 'string'
  && typeof value.sender_key === 'string' && typeof value.device_id === 'string';

export const encryptText = (runtime: Runtime, send: Send, chatId: string, memberIds: string[], text: EncryptedText) => runtime.use(
  async (engine, ownUserId): Promise<SealedText> => {
    const server = serverNameOf(ownUserId);
    const users = [...new Set([ownUserId, ...memberIds.map((id) => matrixUser(id, server))])];
    const roomId = matrixRoom(chatId, server);
    await engine.trackUsers(users);
    await flushKeys(engine, send);
    const claim = await engine.missingSessions(users);
    if (claim) await sendKeyRequests(engine, send, [claim]);
    await sendRoomKeyShares(engine, send, await engine.shareRoomKey(roomId, users, rotations.get(chatId)));
    const frankingKey = createFrankingKey();
    const content = { ...(text.content ?? { msgtype: 'm.text', body: text.body }), [FRANKING_FIELD]: frankingKey };
    const encrypted = JSON.parse(await engine.encrypt(roomId, JSON.stringify(content))) as Record<string, unknown>;
    if (!isEnvelope(encrypted)) throw new Error('the crypto engine returned an unexpected envelope');
    const { algorithm, ciphertext, session_id: sessionId, sender_key: senderKey, device_id: deviceId } = encrypted;
    const envelope: Envelope = { algorithm, ciphertext, session_id: sessionId, sender_key: senderKey, device_id: deviceId };
    const committed = text.content ? canonicalJson(text.content) : text.body;
    return { envelope, frankingKey, frankingCommitment: await frankingCommitment(frankingKey, committed) };
  },
);

const readOne = async (engine: CryptoEngine, server: string, read: EnvelopeToRead): Promise<ReadResult> => {
  const result = await engine.decrypt(matrixRoom(read.chatId, server), {
    sender: matrixUser(read.senderId, server), eventId: `$${read.messageId}`, sentAt: Date.parse(read.sentAt) || 0, content: { ...read.envelope },
  });
  if (result.kind !== 'decrypted') return result;
  const { [FRANKING_FIELD]: frankingKey, ...content } = result.content;
  const { body, msgtype } = content;
  if (typeof body !== 'string' || typeof msgtype !== 'string') return { kind: 'failed' };
  const committed = msgtype === 'm.text' ? body : canonicalJson(content);
  const franking = isFrankingKey(frankingKey) ? { frankingKey, frankingCommitment: await frankingCommitment(frankingKey, committed) } : {};
  if (msgtype === 'm.text') return { kind: 'text', text: body, confirmed: result.confirmed, ...franking };
  if (msgtype === IMPORT_HEADER_MSGTYPE) return { kind: 'text', text: body, confirmed: result.confirmed, header: content, ...franking };
  return CONTENT_TYPES.has(msgtype) ? { kind: 'text', text: body, confirmed: result.confirmed, content, ...franking } : { kind: 'failed' };
};

export const decryptEnvelopes = (runtime: Runtime, send: Send, reads: EnvelopeToRead[]) => runtime.use(
  async (engine, ownUserId): Promise<ReadResult[]> => {
    const server = serverNameOf(ownUserId);
    await engine.trackUsers([...new Set(reads.map((read) => matrixUser(read.senderId, server)))]);
    await flushKeys(engine, send);
    const results: ReadResult[] = [];
    for (const read of reads) results.push(await readOne(engine, server, read));
    return results;
  },
);

export const decryptEnvelope = async (runtime: Runtime, send: Send, read: EnvelopeToRead) => (await decryptEnvelopes(runtime, send, [read]))[0];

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
