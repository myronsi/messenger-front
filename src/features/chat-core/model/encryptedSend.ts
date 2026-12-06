import { encryptText } from '@/shared/lib/encryptedText';
import { sealPoll } from '@/shared/e2eePolls';
import type { components } from '@/shared/api/generated/schema';
import { MENTION_ALL, mentionedNames } from '@/shared/lib/mentions';
import type { EntityId } from '@/shared/api/entityId';
import type { OutgoingPayload } from './types';
import { createEncryptedUpload, type EncryptedUpload } from './encryptedUpload';
import { whileSecuring } from './securingStatus';

export interface EncryptedMember {
  id: string;
  username?: string;
}

export interface ChatEncryption {
  chatId: string;
  members: EncryptedMember[] | (() => Promise<EncryptedMember[]>);
  mentionAll?: boolean;
  onError?: (error: unknown) => void;
}

type SendRequest = components['schemas']['SendMessageRequest'];
export type SealedPollSend = Pick<SendRequest, 'encrypted' | 'franking_commitment' | 'sealed_poll'> & { type: 'poll' };
export type EncryptPoll = (create: components['schemas']['PollCreate']) => Promise<SealedPollSend>;
export type EncryptPayload = ((payload: OutgoingPayload) => Promise<OutgoingPayload>) & { upload?: EncryptedUpload; poll?: EncryptPoll };

const createPollEncryption = (chatId: string, members: () => Promise<string[]>): EncryptPoll => async (create) => {
  const { content, sealedPoll } = await sealPoll(create);
  const memberIds = await members();
  const { envelope, frankingCommitment } = await encryptText({ chatId, memberIds, body: content.body, content: { ...content } });
  return { type: 'poll', encrypted: envelope, franking_commitment: frankingCommitment, sealed_poll: sealedPoll };
};

const isTextEvent = (payload: OutgoingPayload) => (payload.type === 'message' || payload.type === 'edit') && typeof payload.content === 'string';

export const createPayloadEncryption = ({ chatId, members, mentionAll = false, onError }: ChatEncryption): EncryptPayload => {
  const current = async () => (typeof members === 'function' ? members() : members);
  const reported = async <T,>(task: () => Promise<T>) => {
    try {
      return await task();
    } catch (error) {
      onError?.(error);
      throw error;
    }
  };
  const encrypt = (payload: OutgoingPayload) => reported(async () => {
    if (!isTextEvent(payload)) return payload;
    const list = await current();
    const body = payload.content as string;
    const named = new Set(mentionedNames(body));
    const mentions = list.filter((member) => member.username && named.has(member.username.toLowerCase())).map((member) => member.id);
    const memberIds = list.map((member) => member.id);
    const media = payload.type === 'edit' ? payload.media_content as Record<string, unknown> | undefined : undefined;
    const { envelope, frankingCommitment } = await whileSecuring(
      chatId, memberIds.length, () => encryptText({ chatId, memberIds, body, ...(media ? { content: { ...media, body } } : {}) }),
    );
    const rest = { ...payload };
    delete rest.content;
    delete rest.media_content;
    return {
      ...rest, encrypted: envelope, franking_commitment: frankingCommitment, ...(mentions.length ? { mentions } : {}),
      ...(mentionAll && named.has(MENTION_ALL) ? { mentions_all: true } : {}),
    };
  });
  const ids = async () => (await current()).map((member) => member.id);
  const upload = createEncryptedUpload(chatId, ids);
  const poll = createPollEncryption(chatId, ids);
  return Object.assign(encrypt, {
    upload: (request: Parameters<EncryptedUpload>[0]) => reported(() => upload(request)),
    poll: (create: Parameters<EncryptPoll>[0]) => reported(() => poll(create)),
  });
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
