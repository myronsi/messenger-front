import { encryptText } from '@/shared/lib/encryptedText';
import { mentionedNames } from '@/shared/lib/mentions';
import type { EntityId } from '@/shared/api/entityId';
import type { OutgoingPayload } from './types';
import { createEncryptedUpload, type EncryptedUpload } from './encryptedUpload';

export interface ChatEncryption {
  chatId: string;
  members: { id: string; username?: string }[];
}

export type EncryptPayload = ((payload: OutgoingPayload) => Promise<OutgoingPayload>) & { upload?: EncryptedUpload };

const isTextEvent = (payload: OutgoingPayload) => (payload.type === 'message' || payload.type === 'edit') && typeof payload.content === 'string';

export const createPayloadEncryption = ({ chatId, members }: ChatEncryption): EncryptPayload => {
  const memberIds = members.map((member) => member.id);
  const encrypt = async (payload: OutgoingPayload) => {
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
  return Object.assign(encrypt, { upload: createEncryptedUpload(chatId, memberIds) });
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
