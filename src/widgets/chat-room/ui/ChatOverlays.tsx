import type { SocketSender } from '@/shared/api/realtime';
import type { EntityId } from '@/shared/api/entityId';
import React, { MutableRefObject } from 'react';
import { Message, type MessageSelection } from '@/entities/message';
import { ContextMenu, ReactionMenu, ForwardMessageDialog, Modal, SelectionBar, MessageDeleteHost } from '@/features/message-actions';
import { isGoApi } from '@/shared/api/goSocket';

type ContextMenuState = NonNullable<React.ComponentProps<typeof ContextMenu>['contextMenu']>;
type ReactionMenuState = NonNullable<React.ComponentProps<typeof ReactionMenu>['reactionMenu']>;
type ModalState = React.ComponentProps<typeof Modal>['modal'];

interface ChatOverlaysProps {
  contextMenu: ContextMenuState | null;
  reactionMenu: ReactionMenuState | null;
  encrypted?: boolean;
  contextMenuRef: MutableRefObject<HTMLDivElement | null>;
  reactionMenuRef: MutableRefObject<HTMLDivElement | null>;
  messageInputRef: MutableRefObject<HTMLTextAreaElement | null>;
  messages: Message[];
  token: string;
  chatId: EntityId;
  userId: EntityId | null;
  isClosing: boolean;
  wsRef: MutableRefObject<SocketSender | null>;
  setContextMenu: (menu: ContextMenuState | null) => void;
  setReactionMenu: (menu: ReactionMenuState | null) => void;
  setEditingMessage: (message: Message | null) => void;
  setMessageInput: (input: string) => void;
  setReplyTo: (message: Message | null) => void;
  onReply: (message: Message) => void;
  setModal: (modal: ModalState) => void;
  closeMenus: () => void;
  onForward: (message: Message | null) => void;
  forwardMessage: Message | null;
  username: string;
  peerName?: string;
  savedChat?: boolean;
  modal: ModalState;
  selection?: MessageSelection;
  onClearSelection: () => void;
  onSelectAll?: () => void;
}

const mayDeleteForBoth = (userId: EntityId | null) => (message: Message) =>
  !message.system_event && (isGoApi() || !!message.is_own || (userId !== null && message.sender_id === userId));

const ChatOverlays: React.FC<ChatOverlaysProps> = ({
  contextMenu, reactionMenu, encrypted = false, contextMenuRef, reactionMenuRef, messageInputRef, messages,
  token, chatId, userId, isClosing, wsRef, setContextMenu, setReactionMenu,
  setEditingMessage, setMessageInput, setReplyTo, onReply, setModal, closeMenus, onForward,
  forwardMessage, username, peerName, savedChat = false, modal, selection, onClearSelection, onSelectAll,
}) => (
  <>
    {contextMenu && userId !== null && (
      <ContextMenu
        key={`context-${contextMenu.messageId}`}
        ref={contextMenuRef}
        contextMenu={contextMenu}
        messages={messages}
        token={token}
        chatId={chatId}
        userId={userId}
        setContextMenu={setContextMenu}
        setEditingMessage={setEditingMessage}
        setMessageInput={setMessageInput}
        setReplyTo={setReplyTo}
        onReply={onReply}
        setModal={setModal}
        wsRef={wsRef}
        isClosing={isClosing}
        onClose={closeMenus}
        reactionMenu={reactionMenu}
        setReactionMenu={setReactionMenu}
        messageInputRef={messageInputRef}
        onForward={onForward}
        encryptedChat={encrypted}
        canDeleteMessage={mayDeleteForBoth(userId)}
        isDirect
      />
    )}
    {!encrypted && reactionMenu && userId !== null && (
      <ReactionMenu
        key={`reaction-${reactionMenu.message.id}`}
        ref={reactionMenuRef}
        reactionMenu={reactionMenu}
        wsRef={wsRef}
        userId={userId}
        setReactionMenu={setReactionMenu}
        onClose={closeMenus}
        contextMenu={contextMenu}
        setContextMenu={setContextMenu}
        contextMenuRef={contextMenuRef}
      />
    )}
    <ForwardMessageDialog
      open={!!forwardMessage}
      onOpenChange={(open) => { if (!open) onForward(null); }}
      message={forwardMessage}
      source={forwardMessage ? { chatId, message: forwardMessage } : null}
      username={username}
    />
    <SelectionBar
      chatId={chatId}
      messages={messages}
      selection={selection}
      username={username}
      canDeleteForEveryone={mayDeleteForBoth(userId)}
      isDirect encrypted={encrypted}
      peerName={peerName}
      savedChat={savedChat}
      onClear={onClearSelection}
      onSelectAll={onSelectAll}
    />
    <MessageDeleteHost chatId={chatId} peerName={peerName} savedChat={savedChat} />
    <Modal modal={modal} onClose={() => setModal(null)} />
  </>
);

export default ChatOverlays;
