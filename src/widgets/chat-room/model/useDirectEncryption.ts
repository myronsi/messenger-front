import { useMemo } from 'react';
import { useGetOneOnOneChatsQuery } from '@/entities/chat';
import { createPayloadEncryption } from '@/features/chat-core';
import { useChatEncryption } from '@/features/e2ee';
import { isPersistedId, type EntityId } from '@/shared/api/entityId';

export const useDirectEncryption = (chatId: EntityId, username: string) => {
  const { chat } = useGetOneOnOneChatsQuery(username, {
    skip: !username,
    selectFromResult: ({ data }) => ({ chat: data?.chats.find((entry) => String(entry.id) === String(chatId)) }),
  });
  const known = isPersistedId(chatId) && !!chat;
  const { encrypted } = useChatEncryption(known ? String(chatId) : null, chat?.encrypted_since);
  const peerId = chat?.interlocutor_id;
  const peerName = chat?.interlocutor_name;
  const encryptPayload = useMemo(() => (
    encrypted && peerId != null
      ? createPayloadEncryption({ chatId: String(chatId), members: [{ id: String(peerId), username: peerName }] })
      : undefined
  ), [encrypted, peerId, peerName, chatId]);
  return { encrypted, encryptPayload, encryptedPeerId: encrypted && peerId != null ? String(peerId) : null };
};
