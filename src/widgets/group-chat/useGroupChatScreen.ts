import type { Translations } from '@/shared/contexts/LanguageContext';
import { useCallback, useMemo, useRef, useState, type SetStateAction } from 'react';
import type { Message, ModalState, ReactionInfo } from '@/entities/message';
import { placeFailedMessagesByTime, useConversationMessages } from '@/entities/message';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useAccessToken } from '@/shared/auth/session';
import { useGetCurrentUserQuery } from '@/features/profile';
import { useAppDispatch } from '@/shared/hooks/redux';
import type { ComposerDraftHandle } from '@/features/message-composer';
import {
  useChatTransport, useEncryptingSocket, useEncryptionCatchUp, useLatest, useMessageHistory, useMessageSender, useServerOutbox,
  useUnsentMessageStorage,
} from '@/features/chat-core';
import { toast } from '@/shared/ui/sonner';
import { useImportedHistorySync } from '@/features/chat-import';
import type { GroupDetails } from './GroupProfileTypes';
import { useGroupChatSocket } from './useGroupChatSocket';
import { useGroupEncryption } from './useGroupEncryption';
import { useGroupManagement } from './useGroupManagement';
import { useGroupDetails } from './useGroupDetails';
import { useGroupMessageHelpers } from './useGroupMessageHelpers';
import { useGroupMessageMenus } from './useGroupMessageMenus';
import { useGroupProfilePanel } from './useGroupProfilePanel';
import type { GroupChatViewModel, GroupComponentProps, GroupTranslations } from './groupChatTypes';
import { useShortcodeEncoder } from '@/entities/emoji';

export const useGroupChatScreen = ({
  chatId, groupName, username, firstUnreadMessageId, onBack, onOpenUserProfile, messageJumpRequest = null,
}: GroupComponentProps): GroupChatViewModel => {
  const token = useAccessToken() || '';
  const dispatch = useAppDispatch();
  const { translations: rawTranslations, language } = useLanguage();
  const translations = rawTranslations as unknown as GroupTranslations;

  const { messages, setMessages } = useConversationMessages(chatId);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const composerDraftRef = useRef<ComposerDraftHandle | null>(null);
  const encodeEmoji = useShortcodeEncoder();
  const getMessageInput = useCallback(() => encodeEmoji(composerDraftRef.current?.get() ?? ''), [encodeEmoji]);
  const setMessageInput = useCallback((value: SetStateAction<string>) => composerDraftRef.current?.set(value), []);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [forwardMessage, setForwardMessage] = useState<Message | null>(null);
  const [readStatusMessage, setReadStatusMessage] = useState<Message | null>(null);
  const [reactionDetails, setReactionDetails] = useState<{ message: Message; reaction: string; reactions: ReactionInfo[] } | null>(null);
  const { data: me } = useGetCurrentUserQuery(undefined, { skip: !token });
  const currentUserId = me?.id ?? 0;
  const [groupDetails, setGroupDetails] = useState<GroupDetails | null>(null);
  const [groupForm, setGroupForm] = useState({ name: groupName, description: '' });
  const [participantInput, setParticipantInput] = useState('');
  const [isSavingGroup, setIsSavingGroup] = useState(false);

  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const groupAvatarInputRef = useRef<HTMLInputElement>(null);
  const onBackRef = useLatest(onBack);
  const translationsRef = useLatest(rawTranslations as Translations);
  const currentUserIdRef = useLatest(currentUserId);
  const transport = useChatTransport();

  const profilePanel = useGroupProfilePanel();
  const { isOwnMessage, canDeleteMessage, getFormattedDateLabel, getMessageTime } = useGroupMessageHelpers({ username, language, currentUserId, groupDetails });
  const menus = useGroupMessageMenus({ isOwnMessage, messageJumpRequest });

  const history = useMessageHistory({
    chatId, token, username, firstUnreadMessageId, messages, setMessages, currentUserIdRef, onBackRef, translationsRef, setModal,
  });
  useImportedHistorySync(chatId, history.loadLatestMessages);

  const { getAvatarSrc, currentGroupName, currentGroupAvatar, applyGroupDetails, refreshGroupDetails } = useGroupDetails({
    chatId, username, groupName, token, dispatch, groupDetails, groupForm, setGroupDetails, setGroupForm,
  });

  const encryption = useGroupEncryption(chatId, groupDetails, messages);
  const sender = useMessageSender({
    chatId, username, currentUserId, currentUserIdRef, translations: rawTranslations, translationsRef, transport,
    setMessages, getMessageInput, setMessageInput, editingMessage, setEditingMessage, replyTo, setReplyTo,
    encryptPayload: encryption.encryptPayload,
  });
  const reactionFailed = useCallback(() => toast.error(translationsRef.current.messageNotEncrypted), [translationsRef]);
  const reactionSocketRef = useEncryptingSocket(transport.wsRef, encryption.encryptPayload, reactionFailed);

  useUnsentMessageStorage({
    chatId, messages, setMessages, resend: sender.resendPending, notConfirmed: rawTranslations.messageDeliveryNotConfirmed,
  });
  useServerOutbox({ chatId, setMessages, username, senderId: currentUserId, translationsRef });
  const onEncryptionConflict = useEncryptionCatchUp({
    encrypted: encryption.encrypted, messages, refresh: refreshGroupDetails, resend: sender.resendPending,
    fail: (messageId) => sender.markMessageFailed(messageId, translationsRef.current.messageEncryptionChanged),
  });

  useGroupChatSocket({
    token, chatId, username, translations, transport, currentUserIdRef, translationsRef, onBackRef,
    applyGroupDetails, refreshGroupDetails, setMessages, setModal,
    markMessageFailed: sender.markMessageFailed, markLatestPendingMessageFailed: sender.markLatestPendingMessageFailed,
    onReconnected: () => { sender.resendUnconfirmed(); void history.catchUpAfterReconnect(); },
    onOpened: () => { void history.catchUpAfterReconnect(true); },
    onEncryptionConflict,
  });

  const {
    handleSaveGroup, handleGroupAvatarUpload, handleAddParticipant, handleRemoveParticipant,
    handleRoleChange, handleTransferOwner, handleLeaveGroup, handleDeleteGroup, handleGroupBackground, saveGroupEdits,
  } = useGroupManagement({
    chatId, token, groupForm, setModal, translations, setIsSavingGroup, applyGroupDetails, participantInput,
    setParticipantInput, refreshGroupDetails, setGroupConfirm: profilePanel.setGroupConfirm, groupDetails,
    onBack, undoText: { undo: rawTranslations.chatCleanup.undo, countdown: rawTranslations.chatCleanup.undoCountdown },
  });

  const handleOpenUserProfile = (profileUsername: string) => {
    profilePanel.requestCloseGroupProfile();
    setReadStatusMessage(null);
    setReactionDetails(null);
    onOpenUserProfile?.(profileUsername);
  };

  const handleOpenMemberProfile = (profileUsername: string) => {
    if (onOpenUserProfile) profilePanel.openMemberProfile(profileUsername);
  };

  const visibleMessages = useMemo(() => placeFailedMessagesByTime(history.preview ?? messages), [history.preview, messages]);

  const readIds = new Set((readStatusMessage?.read_by || []).map((read) => read.user_id));
  const unreadParticipants = readStatusMessage
    ? (groupDetails?.participants || []).filter((participant) => participant.id !== readStatusMessage.sender_id && !readIds.has(participant.id))
    : [];

  return {
    chatId, username, token, translations, onBack, firstUnreadMessageId,
    currentUserId, groupDetails, currentGroupAvatar, currentGroupName, getAvatarSrc,
    messages: visibleMessages, setMessages, wsRef: reactionSocketRef, isOwnMessage, canDeleteMessage, getFormattedDateLabel, getMessageTime,
    loadOlderMessages: history.loadOlderMessages,
    hasMoreMessages: history.hasMoreMessages,
    isLoadingOlderMessages: history.isLoadingOlderMessages,
    isLoadingInitialMessages: history.isLoadingInitialMessages,
    loadNewerMessages: history.loadNewerMessages,
    loadLatestMessages: history.loadLatestMessages,
    loadMessagesAround: history.loadMessagesAround,
    hasMoreNewerMessages: history.hasMoreNewerMessages,
    isLoadingNewerMessages: history.isLoadingNewerMessages,
    markMessagesRead: history.preview ? undefined : history.markMessagesRead,
    ...menus,
    ...profilePanel,
    handleOpenUserProfile,
    handleOpenMemberProfile,
    messageInputRef, composerDraftRef, setMessageInput, replyTo, setReplyTo, editingMessage, setEditingMessage,
    handleSendMessage: sender.handleSendMessage,
    handleSendSticker: sender.handleSendSticker,
    handleSendRich: sender.handleSendRich,
    handleResendMessage: sender.handleResendMessage,
    handleFileUpload: (file: File | File[], caption?: string) => sender.handleFileUpload(file, encodeEmoji(caption ?? '')),
    createOptimisticUploadMessage: sender.createOptimisticUploadMessage,
    updateOptimisticUploadProgress: sender.updateOptimisticUploadProgress,
    markOptimisticUploadFailed: sender.markOptimisticUploadFailed,
    settleOptimisticUpload: sender.settleOptimisticUpload,
    encrypted: encryption.encrypted, encryptedUpload: encryption.encryptPayload?.upload, changedMembers: encryption.changedMembers,
    modal, setModal, forwardMessage, setForwardMessage,
    readStatusMessage, setReadStatusMessage, reactionDetails, setReactionDetails, unreadParticipants,
    groupForm, setGroupForm, participantInput, setParticipantInput, isSavingGroup, groupAvatarInputRef,
    handleGroupAvatarUpload, handleSaveGroup, handleAddParticipant, handleRemoveParticipant, handleRoleChange,
    handleTransferOwner, handleLeaveGroup, handleDeleteGroup, handleGroupBackground, saveGroupEdits,
  };
};
