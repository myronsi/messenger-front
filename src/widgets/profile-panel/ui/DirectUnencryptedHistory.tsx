import { useMemo } from 'react';
import { useGetOneOnOneChatsQuery } from '@/entities/chat';
import { UnencryptedHistoryRow } from '@/features/chat-cleanup';
import { isPersistedId, type EntityId } from '@/shared/api/entityId';

interface Props {
  chatId?: EntityId;
  name: string;
  currentUsername?: string;
}

export const DirectUnencryptedHistory = ({ chatId, name, currentUsername }: Props) => {
  const known = chatId !== undefined && isPersistedId(chatId);
  const { switched } = useGetOneOnOneChatsQuery(currentUsername ?? '', {
    skip: !currentUsername || !known,
    selectFromResult: ({ data }) => ({ switched: !!data?.chats.find((chat) => String(chat.id) === String(chatId))?.encrypted_since }),
  });
  const target = useMemo(() => (chatId === undefined ? null : { chatId, name, isGroup: false, isSaved: false, canClearForEveryone: true }), [chatId, name]);
  if (!known || !switched || !target) return null;
  return <UnencryptedHistoryRow target={target} />;
};
