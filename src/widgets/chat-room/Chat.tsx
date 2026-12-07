import { isPersistedId, type EntityId } from '@/shared/api/entityId';
import React, { useRef, useState, useEffect } from 'react';
import { useLatestRef } from '@/shared/lib/useLatestRef';
import { ChatHeaderSearch, Message } from '@/entities/message';
import ChatHeader from './ui/ChatHeader';
import { MessageList } from '@/features/message-list';
import { encryptedDrawingSender, ImageDrawingProvider } from '@/features/image-drawing';
import { MessageComposer } from '@/features/message-composer';
import { useStableCallback } from '@/shared/lib/useStableCallback';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useAccessToken } from '@/shared/auth/session';
import { usePreviewChat } from './model/usePreviewChat';
import { usePreviewHandoff } from './model/usePreviewHandoff';
import { useChatRoomState } from './model/useChatRoomState';
import { useChatInteractions } from './model/useChatInteractions';
import { ChatProps } from './model/types';
import ChatOverlays from './ui/ChatOverlays';
import { useMessageSelection, useReplyAction } from '@/features/message-actions';
import { useBackToClose } from '@/shared/lib/useBackToClose';
import ChatUnblockButton from './ui/ChatUnblockButton';
import { useElementHeight } from '@/shared/lib/useElementHeight';
import { useGetCurrentUserQuery } from '@/features/profile';
import { useGetBlockedUsersQuery } from '@/entities/user';
import { useChatRequest } from './model/useChatRequest';
import ChatRequestBanner from './ui/ChatRequestBanner';
import { PlainFallbackNotice } from './ui/PlainFallbackNotice';
import { ContactVerification } from '@/features/e2ee';
import { SetupRequiredGate } from '@/shared/ui/SetupRequiredComposer';
import { useVoiceVideoBlocked } from './model/useVoiceVideoBlocked';
import { DeletedChatFooter } from './ui/DeletedChatFooter';
import { MessagePins, type PinChatContext } from '@/features/message-pins';

export type { ChatProps } from './model/types';

const Chat: React.FC<ChatProps> = ({ chatId, chatName, chatDisplayName, interlocutorIsOnline, interlocutorLastSeen, interlocutorAvatarUrl, username, interlocutorDeleted, firstUnreadMessageId, onBack, setIsUserProfileOpen, onOpenUserProfile, searchRequestKey = 0, messageJumpRequest = null, directDraftDisabled = false, directDraftReason = null, initialPendingApprovalRequest = false, initialPendingApprovalMessage = '', onChatCreated }) => {
  const token = useAccessToken() || '';
  const { translations } = useLanguage();
  const { data: me } = useGetCurrentUserQuery(undefined, { skip: !token });
  const userId = me?.id ?? null;
  const [tempHighlightedMessageId, setTempHighlightedMessageId] = useState<EntityId | null>(null);
  const [presence, setPresence] = useState({ is_online: !!interlocutorIsOnline, last_seen: interlocutorLastSeen || null });

  const isPreview = !isPersistedId(chatId);

  const { data: blockedUsersData } = useGetBlockedUsersQuery();
  const voiceVideoBlocked = useVoiceVideoBlocked(chatId, username);
  const isBlockedByMe = !!blockedUsersData?.users?.some((blockedUser) => blockedUser.username.toLowerCase() === chatName.toLowerCase());
  const isSaved = !!me?.username && me.username.toLowerCase() === chatName.toLowerCase();

  const {
    previewMessageInput,
    setPreviewMessageInput,
    previewFailedMessages,
    isCreatingPreviewChat,
    hasPendingApprovalRequest,
    previewModal,
    setPreviewModal,
    clearPreviewMessages,
    handleSendMessagePreview,
    handleFileUploadPreview,
  } = usePreviewChat({
    chatId,
    chatName,
    chatDisplayName,
    avatarUrl: interlocutorAvatarUrl,
    username,
    userId,
    directDraftDisabled,
    directDraftReason,
    translations,
    initialPendingApprovalRequest,
    initialPendingApprovalMessage,
    onChatCreated,
  });

  const {
    messages, composerDraftRef, setMessageInput, contextMenu, setContextMenu, replyTo, setReplyTo,
    editingMessage, setEditingMessage, setSelectedUser, modal, setModal,
    highlightedMessageId, isLoadingInitialMessages, isLoadingOlderMessages, isLoadingNewerMessages,
    hasMoreMessages, hasMoreNewerMessages, scrollToMessage, loadOlderMessages, loadNewerMessages, loadLatestMessages, loadMessagesAround,
    markMessagesRead, handleSendMessage, handleSendSticker, handleSendRich, handleResendMessage, handleFileUpload,
    createOptimisticUploadMessage, updateOptimisticUploadProgress, markOptimisticUploadFailed,
    settleOptimisticUpload, getFormattedDateLabel, getMessageTime,
    renderMessageContent, wsRef, encrypted, encryptedPeerId, encryptedUpload,
  } = useChatRoomState({
    isPreview, chatId, username, token, onBack, userId: userId || 0, firstUnreadMessageId,
    previewModal,
    setPreviewModal,
    onPresenceUpdate: (update) => {
      if (update.username === chatName) setPresence({ is_online: update.is_online, last_seen: update.last_seen });
    },
  });
  const request = useChatRequest({ chatId, chatName, username, onBack, fallbackError: translations.errorLoading, onError: (message) => setModal({ type: 'error', message }) });
  const chatWindowRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const reactionMenuRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const [composerRef, composerHeight, composerNode] = useElementHeight<HTMLDivElement>();
  const messageRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});
  const lastSearchRequestKeyRef = useRef(searchRequestKey);
  const latestSearchRequestKey = useLatestRef(searchRequestKey);
  const [isClosing, setIsClosing] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  const [reactionMenu, setReactionMenu] = useState<{ message: Message; x: number; y: number; isClosing?: boolean } | null>(null);
  const [forwardMessage, setForwardMessage] = useState<Message | null>(null);

  useEffect(() => {
    if (searchRequestKey !== lastSearchRequestKeyRef.current && searchRequestKey > 0 && !isPreview) {
      setIsSearchOpen(true);
    }
    lastSearchRequestKeyRef.current = searchRequestKey;
  }, [isPreview, searchRequestKey]);

  useEffect(() => {
    setIsSearchOpen(false);
    lastSearchRequestKeyRef.current = latestSearchRequestKey.current;
  }, [chatId, chatName, latestSearchRequestKey]);


  useEffect(() => {
    setPresence({
      is_online: !!interlocutorIsOnline,
      last_seen: interlocutorLastSeen || null,
    });
  }, [interlocutorIsOnline, interlocutorLastSeen, chatName]);

  const closeMenus = () => {
    setContextMenu(null);
    setReactionMenu(null);
    setIsClosing(false);
  };

  const { handleMessageClick, onOpenReactionMenu, onOpenProfile, interlocutorAvatar, jumpToSearchResult, onScrollStart } = useChatInteractions({
    chatName, username, userId, interlocutorDeleted, interlocutorAvatarUrl, messages,
    contextMenu, setContextMenu, reactionMenu, setReactionMenu, setIsClosing,
    closeMenus, messageRefs, onOpenUserProfile, setIsUserProfileOpen, scrollToMessage,
    setTempHighlightedMessageId,
  });
  const latestJump = useLatestRef({ request: messageJumpRequest, jump: jumpToSearchResult });
  const jumpKey = messageJumpRequest?.key;
  useEffect(() => {
    const { request, jump } = latestJump.current;
    if (!request || isPreview) return;
    jump(request.messageId);
  }, [isPreview, jumpKey, latestJump]);

  usePreviewHandoff({
    isPreview, isLoadingHistory: isLoadingInitialMessages, messageCount: messages.length,
    previewCount: previewFailedMessages.length, clearPreviewMessages,
  });

  const displayedMessages = isPreview || (!messages.length && previewFailedMessages.length) ? previewFailedMessages : messages;
  const { selection, clear: clearSelection, selectAll, intercept } = useMessageSelection(chatId, displayedMessages);
  useBackToClose(selection.active, clearSelection, 'selection');
  useBackToClose(isSearchOpen, () => setIsSearchOpen(false), 'search');
  const startReply = useReplyAction({ editingMessage, setReplyTo, setEditingMessage, setMessageInput, messageInputRef });
  const onListMessageClick = useStableCallback(isPreview ? handleMessageClick : intercept(handleMessageClick));
  const onAvatarClick = useStableCallback((profileUsername: string) => {
    if (onOpenUserProfile) onOpenUserProfile(profileUsername);
    else setSelectedUser(profileUsername);
  });
  const onListReactionMenu = useStableCallback(onOpenReactionMenu);
  const onListScrollStart = useStableCallback(onScrollStart);
  const onListReplyClick = useStableCallback(scrollToMessage);
  const onListResend = useStableCallback(handleResendMessage);
  const formatDate = useStableCallback(getFormattedDateLabel);
  const formatTime = useStableCallback(getMessageTime);
  const renderContent = useStableCallback(renderMessageContent);

  return (
    <div data-chat-drop-zone data-chat-id={String(chatId)} className="relative flex h-full flex-col overflow-hidden">
      {isSearchOpen ? <ChatHeaderSearch chatId={chatId} encrypted={encrypted} onClose={() => setIsSearchOpen(false)} onJumpToMessage={jumpToSearchResult} />
        : (<ChatHeader
        chatId={chatId} chatName={chatName} chatDisplayName={chatDisplayName} isOnline={presence.is_online} lastSeen={presence.last_seen}
        interlocutorDeleted={interlocutorDeleted} onBack={onBack} onChatDeleted={onBack} onOpenProfile={onOpenProfile} interlocutorAvatar={interlocutorAvatar}
        onOpenSearch={!isPreview && !interlocutorDeleted ? () => setIsSearchOpen(true) : undefined}
      />)}
      {!isPreview && <MessagePins chatId={chatId} onJump={jumpToSearchResult} hideBar={isSearchOpen} context={{ kind: 'direct', peerName: chatDisplayName || chatName,
        personalOnly: isSaved || request.isRequest || isBlockedByMe || interlocutorDeleted } satisfies PinChatContext} />}
      {request.isRequest && !isSearchOpen && <ChatRequestBanner request={request} chatName={chatName} displayName={chatDisplayName || chatName}
        avatar={interlocutorAvatar} translations={translations} onOpenProfile={onOpenProfile} />}
      {encryptedPeerId && !isSearchOpen && <ContactVerification userId={encryptedPeerId} name={chatDisplayName || chatName} banner />}
      {!isSearchOpen && <PlainFallbackNotice username={username} chatName={chatName} />}
      <ImageDrawingProvider chatId={chatId} enabled={!isPreview && (!encrypted || !!encryptedUpload)} onSent={settleOptimisticUpload}
        send={encrypted && encryptedUpload ? encryptedDrawingSender(encryptedUpload) : undefined}>
      <MessageList
          ref={chatWindowRef}
          chatId={chatId}
          messages={displayedMessages}
          username={username}
          interlocutorDeleted={interlocutorDeleted}
          firstUnreadMessageId={firstUnreadMessageId}
          onMessageClick={onListMessageClick}
          onAvatarClick={onAvatarClick}
          highlightedMessageId={highlightedMessageId}
          contextMenuMessageId={isClosing || contextMenu?.isClosing ? undefined : contextMenu?.messageId}
          composerTargetMessageId={(editingMessage || replyTo)?.id}
          bottomInset={composerHeight} bottomInsetSource={composerNode}
          getFormattedDateLabel={formatDate}
          getMessageTime={formatTime}
          renderMessageContent={renderContent}
          messageRefs={messageRefs}
          onReplyClick={onListReplyClick}
          userId={userId || 0}
          wsRef={wsRef}
          onOpenReactionMenu={onListReactionMenu}
          tempHighlightedMessageId={tempHighlightedMessageId}
          setTempHighlightedMessageId={setTempHighlightedMessageId}
          onLoadOlderMessages={loadOlderMessages}
          onLoadNewerMessages={loadNewerMessages}
          onLoadLatestMessages={loadLatestMessages} onLoadMessagesAround={loadMessagesAround}
          hasMoreMessages={hasMoreMessages}
          hasMoreNewerMessages={hasMoreNewerMessages}
          isLoadingInitialMessages={isLoadingInitialMessages}
          isLoadingOlderMessages={isLoadingOlderMessages}
          isLoadingNewerMessages={isLoadingNewerMessages}
          onMarkMessagesRead={request.readMarker(markMessagesRead)}
          onResendMessage={!isPreview ? onListResend : undefined}
          scrollToBottomKey={chatId} encrypted={encrypted}
          onScrollStart={onListScrollStart}
          selection={isPreview ? undefined : selection}
          onSwipeReply={isPreview ? undefined : startReply}
        />
      </ImageDrawingProvider>
      {!interlocutorDeleted && !isBlockedByMe && (
        <div ref={composerRef} className={`pointer-events-none absolute inset-x-0 bottom-0 z-30 motion-composer ${selection.active || isSearchOpen ? 'is-hidden' : ''}`}>
          <SetupRequiredGate><MessageComposer
            ref={messageInputRef}
            draftRef={composerDraftRef} setReplyTo={setReplyTo} setEditingMessage={setEditingMessage}
            messageInput={isPreview ? previewMessageInput : undefined}
            setMessageInput={isPreview ? setPreviewMessageInput : undefined}
            replyTo={replyTo} editingMessage={editingMessage}
            onSendMessage={isPreview ? handleSendMessagePreview : request.withReply(handleSendMessage)}
            onSendSticker={isPreview || !handleSendSticker ? undefined : request.withReply(handleSendSticker)}
            onSendRich={isPreview || !handleSendRich ? undefined : request.withReply(handleSendRich)}
            onFileUpload={isPreview ? handleFileUploadPreview : request.withReply(handleFileUpload)}
            onCancelReplyOrEdit={() => {
              if (isPreview) {
                setPreviewMessageInput('');
              } else {
                setReplyTo(null);
                setEditingMessage(null);
                if (editingMessage) setMessageInput('');
              }
            }}
            chatId={chatId} token={token}
            disableVoice={isPreview} voiceVideoBlocked={voiceVideoBlocked} voiceUpload={encryptedUpload}
            isSending={isPreview && isCreatingPreviewChat}
            disabled={isPreview && hasPendingApprovalRequest}
            onVoiceUploadStart={createOptimisticUploadMessage}
            onVoiceUploadProgress={updateOptimisticUploadProgress}
            onVoiceUploadError={markOptimisticUploadFailed}
            onVoiceUploadComplete={settleOptimisticUpload}
          /></SetupRequiredGate>
        </div>
      )}
      {!interlocutorDeleted && isBlockedByMe && (
        <ChatUnblockButton username={chatName} onError={(message) => setModal({ type: 'error', message })} />
      )}
      {interlocutorDeleted && !isPreview && (
        <DeletedChatFooter chatId={chatId} chatName={chatName} onDeleted={onBack} />
      )}
      <ChatOverlays
        contextMenu={contextMenu}
        reactionMenu={reactionMenu} encrypted={encrypted}
        contextMenuRef={contextMenuRef}
        reactionMenuRef={reactionMenuRef}
        messageInputRef={messageInputRef}
        messages={messages}
        token={token}
        chatId={chatId}
        userId={userId}
        isClosing={isClosing}
        wsRef={wsRef}
        setContextMenu={setContextMenu}
        setReactionMenu={setReactionMenu}
        setEditingMessage={setEditingMessage}
        setMessageInput={setMessageInput}
        setReplyTo={setReplyTo} onReply={startReply}
        setModal={setModal}
        closeMenus={closeMenus}
        onForward={setForwardMessage}
        forwardMessage={forwardMessage}
        username={username}
        peerName={chatDisplayName || chatName} savedChat={isSaved}
        modal={modal}
        selection={selection} onClearSelection={clearSelection} onSelectAll={selectAll}
      />
    </div>
  );
};

export default Chat;
