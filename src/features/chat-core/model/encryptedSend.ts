import { useMemo, type MutableRefObject } from 'react';
import { reactionContent } from '@/entities/message';
import type { SocketSender } from '@/shared/api/realtime';
import { encryptText } from '@/shared/lib/encryptedText';
import { sealPoll } from '@/shared/e2eePolls';
import type { components } from '@/shared/api/generated/schema';
import { mentionedNames } from '@/shared/lib/mentions';
import type { EntityId } from '@/shared/api/entityId';
import type { OutgoingPayload } from './types';
import { createEncryptedUpload, type EncryptedUpload } from './encryptedUpload';

export interface ChatEncryption {
  chatId: string;
  members: { id: string; username?: string }[];
}

export type SealContent = (body: string, content: Record<string, unknown>) => Promise<{ encrypted: unknown; franking_commitment: string }>;
type SendRequest = components['schemas']['SendMessageRequest'];
export type SealedPollSend = Pick<SendRequest, 'encrypted' | 'franking_commitment' | 'sealed_poll'> & { type: 'poll' };
export type EncryptPoll = (create: components['schemas']['PollCreate']) => Promise<SealedPollSend>;
export type EncryptPayload = ((payload: OutgoingPayload) => Promise<OutgoingPayload>) & { upload?: EncryptedUpload; seal?: SealContent; poll?: EncryptPoll };

const createPollEncryption = (chatId: string, memberIds: string[]): EncryptPoll => async (create) => {
  const { content, sealedPoll } = await sealPoll(create);
  const { envelope, frankingCommitment } = await encryptText({ chatId, memberIds, body: content.body, content: { ...content } });
  return { type: 'poll', encrypted: envelope, franking_commitment: frankingCommitment, sealed_poll: sealedPoll };
};

const isTextEvent = (payload: OutgoingPayload) => (payload.type === 'message' || payload.type === 'edit') && typeof payload.content === 'string';
const isPlainReaction = (payload: OutgoingPayload) => payload.type === 'reaction_add' && typeof payload.reaction === 'string' && !payload.encrypted;

export const createPayloadEncryption = ({ chatId, members }: ChatEncryption): EncryptPayload => {
  const memberIds = members.map((member) => member.id);
  const seal: SealContent = async (body, content) => {
    const { envelope, frankingCommitment } = await encryptText({ chatId, memberIds, body, content });
    return { encrypted: envelope, franking_commitment: frankingCommitment };
  };
  const encrypt = async (payload: OutgoingPayload) => {
    if (isPlainReaction(payload)) {
      const emoji = payload.reaction as string;
      return { type: 'reaction_add', message_id: payload.message_id, ...(await seal(emoji, reactionContent(emoji))) };
    }
    if (!isTextEvent(payload)) return payload;
    const body = payload.content as string;
    const named = new Set(mentionedNames(body));
    const mentions = members.filter((member) => member.username && named.has(member.username.toLowerCase())).map((member) => member.id);
    const media = payload.type === 'edit' ? payload.media_content as Record<string, unknown> | undefined : undefined;
    const { envelope, frankingCommitment } = await encryptText({ chatId, memberIds, body, ...(media ? { content: { ...media, body } } : {}) });
    const rest = { ...payload };
    delete rest.content;
    delete rest.media_content;
    return { ...rest, encrypted: envelope, franking_commitment: frankingCommitment, ...(mentions.length ? { mentions } : {}) };
  };
  return Object.assign(encrypt, { upload: createEncryptedUpload(chatId, memberIds), seal, poll: createPollEncryption(chatId, memberIds) });
};

export const withEncryption = (deliver: (payload: OutgoingPayload) => void, encrypt: EncryptPayload | undefined, onFailed: (id: EntityId) => void) => (
  (payload: OutgoingPayload) => {
    if (!encrypt || !isTextEvent(payload)) {
      if (payload.media_content) onFailed((payload.client_temp_id ?? payload.message_id) as EntityId);
      else deliver(payload);
      return;
    }
    void encrypt(payload).then(deliver, () => onFailed((payload.client_temp_id ?? payload.message_id) as EntityId));
  }
);

export const encryptingSocket = (current: () => SocketSender | null, encrypt: EncryptPayload, onFailed: () => void): SocketSender => ({
  get readyState() { return current()?.readyState ?? WebSocket.CLOSED; },
  close: (code?: number, reason?: string) => current()?.close(code, reason),
  send: (payload) => {
    const socket = current();
    if (!socket) throw new Error('Realtime is disconnected');
    const event = typeof payload === 'string' ? JSON.parse(payload) as OutgoingPayload : null;
    if (!event || !isPlainReaction(event)) {
      socket.send(payload);
      return;
    }
    void encrypt(event).then((sealed) => {
      const live = current();
      if (!live) throw new Error('Realtime is disconnected');
      live.send(JSON.stringify(sealed));
    }).catch(onFailed);
  },
});

export const useEncryptingSocket = (
  wsRef: MutableRefObject<SocketSender | null>, encrypt: EncryptPayload | undefined, onFailed: () => void,
): MutableRefObject<SocketSender | null> => useMemo(
  () => (encrypt ? { current: encryptingSocket(() => wsRef.current, encrypt, onFailed) } : wsRef),
  [wsRef, encrypt, onFailed],
);
