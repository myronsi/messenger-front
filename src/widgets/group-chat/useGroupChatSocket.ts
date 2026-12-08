import { isOffline } from '@/shared/lib/network';
import type { SocketSender } from '@/shared/api/realtime';
import type { EntityId } from '@/shared/api/entityId';
import type { Translations } from '@/shared/contexts/LanguageContext';
import { useCallback } from 'react';
import { closeForGood } from '@/shared/api/reconnect';
import type { MutableRefObject } from 'react';
import { useChatSocket, useMessageEvents, type ChatTransport, type ServerEvent } from '@/features/chat-core';
import type { Message, ModalState } from '@/entities/message';
import type { GroupTranslations, RawGroupDetails } from './groupChatTypes';

interface UseGroupChatSocketArgs {
  token: string;
  chatId: EntityId;
  username: string;
  translations: GroupTranslations;
  transport: ChatTransport;
  currentUserIdRef: MutableRefObject<EntityId>;
  translationsRef: MutableRefObject<Translations>;
  onBackRef: MutableRefObject<() => void>;
  applyGroupDetails: (raw: RawGroupDetails, syncCache?: boolean) => void;
  refreshGroupDetails: () => Promise<void>;
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  setModal: React.Dispatch<React.SetStateAction<ModalState | null>>;
  markMessageFailed: (messageId: EntityId, message?: string) => boolean;
  markLatestPendingMessageFailed: (message?: string) => boolean;
  onReconnected: () => void;
  onOpened: () => void;
  onEncryptionConflict?: (messageId: EntityId, code?: string) => boolean;
}

// Group chats reuse the shared message socket and only add the group-membership events on top.
export const useGroupChatSocket = ({
  token, chatId, username, translations, transport, currentUserIdRef, translationsRef, onBackRef,
  applyGroupDetails, refreshGroupDetails, setMessages, setModal, markMessageFailed, markLatestPendingMessageFailed,
  onReconnected, onOpened, onEncryptionConflict,
}: UseGroupChatSocketArgs) => {
  const handleGroupEvent = useCallback((event: ServerEvent, socket: SocketSender) => {
    if (event.type === 'group_updated' && event.group?.chat_id === chatId) {
      if (event.group.participants) applyGroupDetails(event.group as RawGroupDetails);
      else void refreshGroupDetails();
      if (event.removed_username === username) {
        setModal({ type: 'error', message: translations.groupDeletedOrUnavailable });
        closeForGood(socket, 'Removed from group');
        setTimeout(() => onBackRef.current(), 1000);
      }
    } else if ((event.type === 'group_invite_rejected' || event.type === 'group_invite_approved') && event.chat_id === chatId) {
      void refreshGroupDetails();
    }
  }, [applyGroupDetails, chatId, onBackRef, refreshGroupDetails, setModal, translations, username]);

  const handleSocketEvent = useMessageEvents({
    chatId, username, transport, currentUserIdRef, translationsRef, onBackRef, setMessages, setModal,
    markMessageFailed, markLatestPendingMessageFailed, chatDeletedKey: 'groupDeleted', onExtraEvent: handleGroupEvent, onEncryptionConflict,
  });

  useChatSocket({
    chatId, token, transport, onEvent: handleSocketEvent,
    onConnectionFailed: () => { if (!isOffline()) setModal({ type: 'error', message: translationsRef.current.webSocketError }); },
    onReconnected: () => {
      onReconnected();
      // Membership or settings may have changed while disconnected.
      void refreshGroupDetails();
    },
    onOpened,
  });
};
