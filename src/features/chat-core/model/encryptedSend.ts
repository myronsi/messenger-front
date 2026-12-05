import { encryptText } from '@/shared/lib/encryptedText';
import { mentionedNames } from '@/shared/lib/mentions';
import type { EntityId } from '@/shared/api/entityId';
import type { OutgoingPayload } from './types';

export interface ChatEncryption {
  chatId: string;
  members: { id: string; username?: string }[];
}

export type EncryptPayload = (payload: OutgoingPayload) => Promise<OutgoingPayload>;

const isTextEvent = (payload: OutgoingPayload) => (payload.type === 'message' || payload.type === 'edit') && typeof payload.content === 'string';

export const createPayloadEncryption = ({ chatId, members }: ChatEncryption): EncryptPayload => async (payload) => {
  if (!isTextEvent(payload)) return payload;
  const body = payload.content as string;
  const named = new Set(mentionedNames(body));
  const mentions = members.filter((member) => member.username && named.has(member.username.toLowerCase())).map((member) => member.id);
  const { envelope, frankingCommitment } = await encryptText({ chatId, memberIds: members.map((member) => member.id), body });
  const rest = { ...payload };
  delete rest.content;
  return { ...rest, encrypted: envelope, franking_commitment: frankingCommitment, ...(mentions.length ? { mentions } : {}) };
};

export const withEncryption = (deliver: (payload: OutgoingPayload) => void, encrypt: EncryptPayload | undefined, onFailed: (id: EntityId) => void) => (
  (payload: OutgoingPayload) => {
    if (!encrypt || !isTextEvent(payload)) {
      deliver(payload);
      return;
    }
    void encrypt(payload).then(deliver, () => onFailed((payload.client_temp_id ?? payload.message_id) as EntityId));
  }
);
