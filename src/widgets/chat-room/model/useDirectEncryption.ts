import { useCallback, useMemo } from 'react';
import { chatApi, useGetOneOnOneChatsQuery } from '@/entities/chat';
import { createPayloadEncryption } from '@/features/chat-core';
import { useChatEncryption } from '@/features/e2ee';
import { isPersistedId, type EntityId } from '@/shared/api/entityId';
import { useAppDispatch } from '@/shared/hooks/redux';
import { readEncryptedSince } from './firstMessage';

export const useDirectEncryption = (chatId: EntityId, username: string) => {
  const dispatch = useAppDispatch();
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
  const refreshEncryption = useCallback(async () => {
    const since = await readEncryptedSince(String(chatId));
    if (since) {
      dispatch(chatApi.util.updateQueryData('getOneOnOneChats', username, (draft) => {
        const entry = draft.chats.find((item) => String(item.id) === String(chatId));
        if (entry) entry.encrypted_since = since;
      }));
    }
    return !!since;
  }, [chatId, dispatch, username]);
  return { encrypted, encryptPayload, encryptedPeerId: encrypted && peerId != null ? String(peerId) : null, refreshEncryption };
};
