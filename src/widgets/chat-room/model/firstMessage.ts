import { apiClient } from '@/shared/api/client';
import { contractData } from '@/shared/api/tasks';
import { EncryptionUnavailable, encryptText } from '@/shared/lib/encryptedText';
import type { CreateChatArgs, CreateChatResponse } from '@/entities/chat';

type FirstField = Pick<CreateChatArgs, 'initial_message' | 'initial_encrypted'>;

export type FirstOutcome = 'sent' | 'request' | 'already-pending' | 'waiting';

export interface FirstMessage {
  content: string;
  clientTempId: string;
}

export interface FirstMessageDeps {
  ownId: string | null;
  createWith: (field: FirstField) => Promise<CreateChatResponse>;
}

const MODE_CONFLICTS = new Set(['chat_encrypted', 'chat_not_encrypted']);

export const modeConflict = (error: unknown) => {
  const { status, data } = (error ?? {}) as { status?: unknown; data?: { code?: unknown } | null };
  const code = data?.code;
  return status === 409 && typeof code === 'string' && MODE_CONFLICTS.has(code) ? code : null;
};

export const membersOf = (ownId: string | null, peerId: unknown) => [...new Set([ownId, peerId == null ? null : String(peerId)])]
  .filter((id): id is string => !!id);

const sealed = async (chatId: string, memberIds: string[], body: string) => {
  const { envelope, frankingCommitment } = await encryptText({ chatId, memberIds, body }).catch(() => {
    throw new EncryptionUnavailable();
  });
  return { encrypted: envelope, franking_commitment: frankingCommitment };
};

const readEncrypted = async (chatId: string) => !!contractData(await apiClient.GET('/chats/{chat_id}', {
  params: { path: { chat_id: chatId } },
})).encrypted_since;

export const sendToChat = async (chatId: string, encrypted: boolean, memberIds: string[], message: FirstMessage) => {
  const post = async (asEnvelope: boolean) => contractData(await apiClient.POST('/chats/{chat_id}/messages', {
    params: { path: { chat_id: chatId } },
    body: {
      client_temp_id: message.clientTempId, type: 'text',
      ...(asEnvelope ? await sealed(chatId, memberIds, message.content) : { content: message.content }),
    },
  }));
  try {
    await post(encrypted);
  } catch (error) {
    if (!modeConflict(error)) throw error;
    const now = await readEncrypted(chatId);
    if (now === encrypted) throw error;
    await post(now);
  }
};

const attachToRequest = async (response: CreateChatResponse, memberIds: string[], content: string, deps: FirstMessageDeps) => {
  const reserved = response.reserved_chat_id == null ? null : String(response.reserved_chat_id);
  const field = async (current: string | null): Promise<FirstField> => (
    current ? { initial_encrypted: await sealed(current, memberIds, content) } : { initial_message: content }
  );
  try {
    return await deps.createWith(await field(reserved));
  } catch (error) {
    if (!modeConflict(error)) throw error;
    const again = await deps.createWith({});
    if (!again.approval_required) return again;
    const current = again.reserved_chat_id == null ? null : String(again.reserved_chat_id);
    if (current === reserved) throw error;
    return deps.createWith(await field(current));
  }
};

export const sendFirstMessage = async (
  created: Promise<CreateChatResponse>, first: boolean, message: FirstMessage, deps: FirstMessageDeps,
): Promise<FirstOutcome> => {
  const response = await created;
  const memberIds = membersOf(deps.ownId, response.user_id);
  if (response.approval_required) {
    if (!first) return 'waiting';
    if (response.already_pending) return 'already-pending';
    const answer = await attachToRequest(response, memberIds, message.content, deps);
    if (answer.approval_required) return 'request';
    if (answer.chat_id == null) throw new Error('Chat was not created');
    await sendToChat(String(answer.chat_id), !!answer.encrypted, memberIds, message);
    return 'sent';
  }
  if (response.chat_id == null) throw new Error('Chat was not created');
  await sendToChat(String(response.chat_id), !!response.encrypted, memberIds, message);
  return 'sent';
};
