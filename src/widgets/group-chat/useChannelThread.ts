import { useEffect, useMemo, useState } from 'react';
import { MessageCircle, MessageCircleOff } from 'lucide-react';
import type { ChatSearchResult, Message, PostCommentsHandlers } from '@/entities/message';
import { consumeCommentThreadRequest, useCommentThreadRequest, useSetPostCommentsMutation } from '@/features/channel-comments';
import { isPersistedId, type EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useBackToClose } from '@/shared/lib/useBackToClose';
import { useStableCallback } from '@/shared/lib/useStableCallback';
import type { MenuAction } from '@/shared/ui/ContextMenuComponent';
import { toast } from '@/shared/ui/sonner';
import type { GroupDetails } from './GroupProfileTypes';

export interface OpenThread {
  postId: string;
  focusId: string | null;
  focusParentId: string | null;
}

interface Options {
  chatId: EntityId;
  channel: boolean;
  groupDetails: GroupDetails | null;
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  jumpTo: (messageId: EntityId) => void;
}

const idOrNull = (id: EntityId | null | undefined) => (id == null ? null : String(id));

export const useChannelThread = ({ chatId, channel, groupDetails, messages, setMessages, jumpTo }: Options) => {
  const t = useLanguage().translations.channelComments;
  const [thread, setThread] = useState<OpenThread | null>(null);
  const request = useCommentThreadRequest(chatId);
  const [setPostComments] = useSetPostCommentsMutation();
  useEffect(() => { setThread(null); }, [chatId]);
  useEffect(() => {
    if (!request) return;
    setThread({ postId: request.postId, focusId: request.commentId, focusParentId: request.parentId });
    consumeCommentThreadRequest(request.key);
  }, [request]);
  useBackToClose(!!thread, () => setThread(null), 'commentThread');

  const channelOff = channel && (groupDetails?.comments_enabled === false || !!groupDetails?.suspended);
  const patchPost = useStableCallback((postId: EntityId, patch: (message: Message) => Message) => setMessages((previous) => previous.map((message) => (
    String(message.id) === String(postId) ? patch(message) : message
  ))));
  const open = useStableCallback((message: Message) => setThread({ postId: String(message.id), focusId: null, focusParentId: null }));
  const handlers = useMemo<PostCommentsHandlers | null>(
    () => (channel && isPersistedId(chatId) ? { open, channelOff } : null),
    [channel, channelOff, chatId, open],
  );
  const onCountChange = useStableCallback((postId: EntityId, delta: number) => patchPost(postId, (message) => (
    { ...message, comment_count: Math.max(0, (message.comment_count ?? 0) + delta) }
  )));
  const openComment = (comment: ChatSearchResult) => {
    if (!comment.thread_root_id) return;
    jumpTo(comment.thread_root_id);
    setThread({ postId: String(comment.thread_root_id), focusId: String(comment.id), focusParentId: idOrNull(comment.parent_id) });
  };

  const role = groupDetails?.current_user_role;
  const managesPosts = channel && (role === 'owner' || role === 'admin');
  const postActions = managesPosts ? (message: Message, closeMenu: () => void): MenuAction[] => {
    if (message.comment_count == null || message.is_deleted || !isPersistedId(message.id)) return [];
    const on = message.comments_enabled !== false;
    return [{
      key: 'post-comments', icon: on ? MessageCircleOff : MessageCircle, label: on ? t.turnOff : t.turnOn,
      onClick: () => {
        closeMenu();
        patchPost(message.id, (item) => ({ ...item, comments_enabled: !on }));
        setPostComments({ chatId, messageId: message.id, enabled: !on }).unwrap().catch(() => {
          patchPost(message.id, (item) => ({ ...item, comments_enabled: on }));
          toast(t.actionFailed);
        });
      },
    }];
  } : undefined;

  const post = thread ? messages.find((message) => String(message.id) === thread.postId) : undefined;
  return { thread, close: () => setThread(null), post, handlers, channelOff, onCountChange, openComment, postActions };
};

export type ChannelThread = ReturnType<typeof useChannelThread>;
