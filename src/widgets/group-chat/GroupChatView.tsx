import { AuthenticatedImage } from '@/shared/ui/AuthenticatedImage';
import { isPersistedId } from '@/shared/api/entityId';
import React, { useMemo, useState } from 'react';
import { ChatHeaderSearch, PostCommentsContext, asChannelPosts, type Message, type ReactionInfo } from '@/entities/message';
import { CommentThreadPanel } from '@/features/channel-comments';
import { unescapeCurlyBraces, useSecuringMembers } from '@/features/chat-core';
import { ContactVerification, HistoryLoading, SetupRequiredComposer, useSetupRequired } from '@/features/e2ee';
import { SetupNeededComposer } from '@/features/group-encryption';
import { useE2eeSetupState } from '@/shared/lib/e2eeSetupState';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { MessageList } from '@/features/message-list';
import { encryptedDrawingSender, ImageDrawingProvider } from '@/features/image-drawing';
import { MessageComposer } from '@/features/message-composer';
import { useStableCallback } from '@/shared/lib/useStableCallback';
import { ContextMenu, ReactionMenu, Modal, ForwardMessageDialog, SelectionBar, MessageDeleteHost, useMessageSelection, useReplyAction } from '@/features/message-actions';
import { useBackToClose } from '@/shared/lib/useBackToClose';
import GroupProfileDialog from './GroupProfileDialog';
import GroupChatHeader from './GroupChatHeader';
import GroupReadStatusDialog from './GroupReadStatusDialog';
import { useChannelThread } from './useChannelThread';
import MentionJumpButton from './MentionJumpButton';
import ChannelFooter from './ChannelFooter';
import { canPostAs, isChannelMode } from '@/entities/chat';
import { ChannelSuspendedBanner, isSuspendedChannel } from '@/entities/group';
import { MessagePins } from '@/features/message-pins';
import type { GroupChatViewModel } from './groupChatTypes';
import { useElementHeight } from '@/shared/lib/useElementHeight';
import { ReactionEmoji } from '@/entities/emoji';
import { EmojiText } from '@/shared/ui/CustomEmoji';

const renderMessageContent = (message: Message) => message.type === 'message' && typeof message.content === 'string'
  ? unescapeCurlyBraces(message.content)
  : undefined;

const GroupChatView: React.FC<{ model: GroupChatViewModel }> = ({ model }) => {
  const [composerRef, composerHeight, composerNode] = useElementHeight<HTMLDivElement>();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const {
     onBack, openGroupProfile, currentGroupAvatar, currentGroupName, groupDetails, translations, messages,
     username, currentUserId, firstUnreadMessageId, handleMessageClick, handleOpenUserProfile, handleOpenMemberProfile,
     highlightedMessageId, contextMenu, getFormattedDateLabel, getMessageTime, messageRefs, canDeleteMessage,
     jumpToSearchResult, scrollToMessage, wsRef, openMenus, tempHighlightedMessageId,
     setTempHighlightedMessageId, loadOlderMessages, hasMoreMessages, isLoadingOlderMessages,
     isLoadingInitialMessages, loadNewerMessages, loadLatestMessages, loadMessagesAround, hasMoreNewerMessages,
     isLoadingNewerMessages, markMessagesRead, isOwnMessage, setReadStatusMessage, setReactionDetails, chatId,
     closeMenus, reactionMenu, messageInputRef, composerDraftRef, setMessageInput, replyTo, editingMessage,
     handleSendMessage, handleSendSticker, handleSendRich, handleFileUpload, handleResendMessage, setReplyTo, setEditingMessage, token,
     createOptimisticUploadMessage, updateOptimisticUploadProgress, markOptimisticUploadFailed,
     settleOptimisticUpload, contextMenuRef, setContextMenu, setModal, isClosing, setForwardMessage,
     reactionMenuRef, setReactionMenu, renderGroupProfile, isGroupProfileClosing, requestCloseGroupProfile,
     groupForm, setGroupForm, participantInput, setParticipantInput, isSavingGroup, groupAvatarInputRef,
     getAvatarSrc, handleGroupAvatarUpload, handleGroupBackground, handleSaveGroup, saveGroupEdits, handleAddParticipant, handleRemoveParticipant,
     handleRoleChange, handleTransferOwner, handleLeaveGroup, handleDeleteGroup, groupConfirm, setGroupConfirm,
     unreadParticipants, readStatusMessage, reactionDetails, modal, forwardMessage, setMessages, encrypted, encryptedUpload, changedMembers,
  } = model;
  const securing = useSecuringMembers(String(chatId));
  const groupEncryptionText = useLanguage().translations.groupEncryption;
  const setupNeeded = useE2eeSetupState() === 'needed' && encrypted;
  const setupRequired = useSetupRequired();
  const channel = isChannelMode(groupDetails?.group_mode);
  const suspended = channel && isSuspendedChannel(groupDetails);
  const canPost = canPostAs(groupDetails?.group_mode, groupDetails?.current_user_role) && !suspended;
  const shownMessages = useMemo(() => (channel ? asChannelPosts(messages, { name: currentGroupName, avatarUrl: currentGroupAvatar }) : messages),
    [channel, currentGroupAvatar, currentGroupName, messages]);
  const comments = useChannelThread({ chatId, channel, groupDetails, messages, setMessages, jumpTo: jumpToSearchResult });
  const { selection, clear: clearSelection, selectAll, intercept } = useMessageSelection(chatId, messages);
  useBackToClose(selection.active, clearSelection, 'selection');
  useBackToClose(isSearchOpen, () => setIsSearchOpen(false), 'search');
  const startReply = useReplyAction({ editingMessage, setReplyTo, setEditingMessage, setMessageInput, messageInputRef });
  const onListMessageClick = useStableCallback(intercept(handleMessageClick));
  const onListAvatarClick = useStableCallback(handleOpenUserProfile);
  const onListReactionMenu = useStableCallback((message: Message, event: React.MouseEvent) => openMenus(message, event));
  const onListReadStatus = useStableCallback((message: Message) => { if (!channel && isOwnMessage(message)) setReadStatusMessage(message); });
  const onListReactionDetails = useStableCallback((message: Message, reaction: string, reactions: ReactionInfo[]) => (
    setReactionDetails({ message, reaction, reactions })
  ));
  const onListResend = useStableCallback(handleResendMessage);
  const onListScrollStart = useStableCallback(() => { if (contextMenu || reactionMenu) closeMenus(); });
  return (
    <div className="relative flex h-full overflow-hidden">
    <div data-chat-drop-zone data-chat-id={String(chatId)} className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      {isSearchOpen ? (
        <ChatHeaderSearch chatId={chatId} encrypted={encrypted} onClose={() => setIsSearchOpen(false)} onJumpToMessage={jumpToSearchResult}
          channel={channel} onOpenComment={comments.openComment} />
      ) : (
      <GroupChatHeader chatId={chatId} name={currentGroupName} avatar={currentGroupAvatar} channel={channel}
        participantCount={channel ? groupDetails?.member_count : groupDetails?.participants.length}
        description={groupDetails?.description} translations={translations} onBack={onBack} onOpenProfile={openGroupProfile}
        onOpenSearch={isPersistedId(chatId) ? () => setIsSearchOpen(true) : undefined} />
      )}
      {suspended && <ChannelSuspendedBanner className="mx-3 mt-2 shrink-0" />}
      {!channel && !isSearchOpen && <HistoryLoading chatId={String(chatId)} historyPending={!!groupDetails?.my_history_pending} />}
      {!isSearchOpen && changedMembers.map((member) => <ContactVerification key={member.id} userId={member.id} name={member.name} banner />)}
      <MessagePins chatId={chatId} onJump={jumpToSearchResult} hideBar={isSearchOpen} context={{ kind: 'group', role: groupDetails?.current_user_role, channel }} />
      <ImageDrawingProvider chatId={chatId} enabled={isPersistedId(chatId) && (!encrypted || !!encryptedUpload)} onSent={settleOptimisticUpload}
        send={encrypted && encryptedUpload ? encryptedDrawingSender(encryptedUpload) : undefined}>
      <PostCommentsContext.Provider value={comments.handlers}>
      <MessageList
        chatId={chatId}
        messages={shownMessages}
        username={username}
        userId={currentUserId}
        interlocutorDeleted={false}
        firstUnreadMessageId={firstUnreadMessageId}
        onMessageClick={onListMessageClick}
        onAvatarClick={onListAvatarClick}
        highlightedMessageId={highlightedMessageId}
        contextMenuMessageId={isClosing || contextMenu?.isClosing ? undefined : contextMenu?.messageId}
        composerTargetMessageId={(editingMessage || replyTo)?.id}
        bottomInset={composerHeight} bottomInsetSource={composerNode}
        getFormattedDateLabel={getFormattedDateLabel}
        getMessageTime={getMessageTime}
        renderMessageContent={renderMessageContent}
        messageRefs={messageRefs}
        onReplyClick={scrollToMessage}
        wsRef={wsRef}
        onOpenReactionMenu={onListReactionMenu}
        tempHighlightedMessageId={tempHighlightedMessageId}
        setTempHighlightedMessageId={setTempHighlightedMessageId}
        onLoadOlderMessages={loadOlderMessages}
        onLoadNewerMessages={loadNewerMessages}
        onLoadLatestMessages={loadLatestMessages}
        onLoadMessagesAround={loadMessagesAround}
        hasMoreNewerMessages={hasMoreNewerMessages}
        isLoadingNewerMessages={isLoadingNewerMessages}
        onMarkMessagesRead={markMessagesRead}
        onResendMessage={onListResend}
        hasMoreMessages={hasMoreMessages}
        isLoadingOlderMessages={isLoadingOlderMessages}
        isLoadingInitialMessages={isLoadingInitialMessages}
        isGroup
        hideTyping={channel}
        onOpenReadStatus={onListReadStatus}
        onOpenReactionDetails={onListReactionDetails}
        scrollToBottomKey={chatId}
        bottomAction={<MentionJumpButton chatId={chatId} username={username} onJump={jumpToSearchResult} />}
        selection={selection} onSwipeReply={canPost ? startReply : undefined}
        onScrollStart={onListScrollStart}
      />
      </PostCommentsContext.Provider>
      </ImageDrawingProvider>

      <div ref={composerRef} className={`pointer-events-none absolute inset-x-0 bottom-0 z-30 motion-composer ${selection.active || isSearchOpen ? 'is-hidden' : ''}`}>
        {canPost && securing !== null && (
          <p role="status" data-testid="group-securing" className="pointer-events-auto mx-auto mb-1 w-fit rounded-full bg-card/90 px-3 py-1 text-xs text-muted-foreground shadow-sm">
            {fillTemplate(groupEncryptionText.securing, { count: securing.toLocaleString() })}
          </p>
        )}
        {setupNeeded ? <SetupNeededComposer /> : canPost && setupRequired ? <SetupRequiredComposer /> : canPost ? <MessageComposer
          ref={messageInputRef}
          draftRef={composerDraftRef} setReplyTo={setReplyTo} setEditingMessage={setEditingMessage}
          replyTo={replyTo}
          editingMessage={editingMessage}
          onSendMessage={handleSendMessage}
          onSendSticker={handleSendSticker}
          onSendRich={handleSendRich}
          onFileUpload={handleFileUpload}
          onCancelReplyOrEdit={() => {
            setReplyTo(null);
            setEditingMessage(null);
            if (editingMessage) setMessageInput('');
          }}
          chatId={chatId}
          token={token}
          onVoiceUploadStart={createOptimisticUploadMessage}
          onVoiceUploadProgress={updateOptimisticUploadProgress}
          onVoiceUploadError={markOptimisticUploadFailed}
          onVoiceUploadComplete={settleOptimisticUpload}
          voiceUpload={encryptedUpload}
          mentions={groupDetails ? {
            members: groupDetails.participants,
            canMentionAll: !channel && (groupDetails.current_user_role === 'owner' || groupDetails.current_user_role === 'admin'),
          } : undefined}
        /> : <ChannelFooter chatId={chatId} />}
      </div>

      {contextMenu && isPersistedId(currentUserId) && (
        <ContextMenu
          ref={contextMenuRef}
          contextMenu={contextMenu}
          messages={shownMessages}
          token={token}
          chatId={chatId}
          userId={currentUserId}
          setContextMenu={setContextMenu}
          setEditingMessage={setEditingMessage}
          setMessageInput={setMessageInput}
          setReplyTo={setReplyTo} onReply={canPost ? startReply : undefined}
          setModal={setModal}
          wsRef={wsRef}
          isClosing={isClosing}
          onClose={closeMenus}
          reactionMenu={reactionMenu}
          setReactionMenu={setReactionMenu}
          messageInputRef={messageInputRef}
          canDeleteMessage={canDeleteMessage}
          onForward={setForwardMessage}
          encryptedChat={encrypted}
          messageActions={comments.postActions}
        />
      )}

      {reactionMenu && isPersistedId(currentUserId) && (
        <ReactionMenu
          ref={reactionMenuRef}
          reactionMenu={reactionMenu}
          wsRef={wsRef}
          userId={currentUserId}
          setReactionMenu={setReactionMenu}
          onClose={closeMenus}
          contextMenu={contextMenu}
          setContextMenu={setContextMenu}
          contextMenuRef={contextMenuRef}
        />
      )}

      <GroupProfileDialog
        open={renderGroupProfile}
        isClosing={isGroupProfileClosing}
        onOpenChange={(nextOpen) => (nextOpen ? openGroupProfile() : requestCloseGroupProfile())}
        onJumpToMessage={(messageId) => { requestCloseGroupProfile(); jumpToSearchResult(messageId); }}
        chatId={chatId}
        groupDetails={groupDetails}
        currentGroupName={currentGroupName}
        currentGroupAvatar={currentGroupAvatar}
        groupForm={groupForm}
        setGroupForm={setGroupForm}
        participantInput={participantInput}
        setParticipantInput={setParticipantInput}
        isSavingGroup={isSavingGroup}
        currentUsername={username}
        groupAvatarInputRef={groupAvatarInputRef}
        getAvatarSrc={getAvatarSrc}
        onAvatarUpload={handleGroupAvatarUpload}
        onSaveBackground={handleGroupBackground}
        onSaveGroup={handleSaveGroup}
        onSaveGroupEdits={saveGroupEdits}
        onAddParticipant={handleAddParticipant}
        onRemoveParticipant={handleRemoveParticipant}
        onRoleChange={handleRoleChange}
        onTransferOwner={handleTransferOwner}
        onLeaveGroup={handleLeaveGroup}
        onDeleteGroup={handleDeleteGroup}
        onOpenUserProfile={handleOpenMemberProfile}
        groupConfirm={groupConfirm}
        onCloseGroupConfirm={() => setGroupConfirm(null)}
      />

      <GroupReadStatusDialog readStatusMessage={readStatusMessage} unreadParticipants={unreadParticipants} translations={translations}
        getAvatarSrc={getAvatarSrc} handleOpenUserProfile={handleOpenUserProfile} onClose={() => setReadStatusMessage(null)} />

      <Dialog open={!!reactionDetails} onOpenChange={(open) => !open && setReactionDetails(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{reactionDetails && <ReactionEmoji reaction={reactionDetails.reaction} />} {translations.reactions || 'Reactions'}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[50vh] space-y-2 overflow-y-auto">
            {reactionDetails?.reactions.map((reaction) => (
              <button key={`${reaction.user_id}-${reaction.reaction}`} type="button" onClick={() => reaction.username && handleOpenUserProfile(reaction.username)} className="flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-accent">
                <AuthenticatedImage src={getAvatarSrc(reaction.avatar_url)} alt={reaction.display_name || reaction.username || ''} className="h-8 w-8 rounded-full object-cover" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium"><EmojiText text={reaction.display_name || reaction.username} /></div>
                  {reaction.username && <div className="truncate text-xs text-muted-foreground">@{reaction.username}</div>}
                </div>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Modal modal={modal} onClose={() => setModal(null)} />
      <MessageDeleteHost chatId={chatId} />
      <SelectionBar chatId={chatId} messages={messages} selection={selection} username={username} canDeleteForEveryone={canDeleteMessage} encrypted={encrypted}
        onClear={clearSelection} onSelectAll={selectAll} />
      <ForwardMessageDialog
        open={!!forwardMessage}
        onOpenChange={(open) => {
          if (!open) setForwardMessage(null);
        }}
        message={forwardMessage}
        source={forwardMessage ? { chatId, message: forwardMessage } : null}
        username={username}
      />
    </div>
    {comments.thread && channel && isPersistedId(currentUserId) && (
      <CommentThreadPanel key={`${comments.thread.postId}:${comments.thread.focusId ?? ''}`} chatId={chatId} postId={comments.thread.postId}
        post={comments.post} focusId={comments.thread.focusId} focusParentId={comments.thread.focusParentId} currentUserId={currentUserId}
        role={groupDetails?.current_user_role} channelCommentsEnabled={!comments.channelOff} slowMode={groupDetails?.comment_slow_mode ?? 0}
        onClose={comments.close} onCountChange={comments.onCountChange} />
    )}
    </div>
  );
};

export default GroupChatView;
