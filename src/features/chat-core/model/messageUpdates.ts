import { isPersistedId } from '@/shared/api/entityId';
import type { EntityId } from '@/shared/api/entityId';
import {
  decryptedContent, forgetSealedReaction, plainText, sortMessages, withCountChange, type EncryptedReaction, type FileMessageContent, type Message,
  type MessageAttachment, type ReactionInfo,
} from '@/entities/message';
import { resolveMediaUrl } from '@/shared/lib/resolveMediaUrl';
import type { NewMessageEvent, PostStatsItem } from './socketEvents';

export interface ReaderInfo {
  username?: string;
  display_name?: string;
  avatar_url?: string;
}

const isSameSender = (a: Message, b: Message) => (!!a.sender_id && a.sender_id === b.sender_id) || a.sender === b.sender;

export const buildMessageFromSocketEvent = (
  event: NewMessageEvent,
  context: { currentUserId: EntityId; username: string }
): Message => ({
  id: event.data.message_id,
  client_temp_id: event.data.client_temp_id ?? null,
  sender_id: event.sender_id,
  is_own: context.currentUserId
    ? event.sender_id === context.currentUserId
    : String(event.sender_username || event.username || '').toLowerCase() === context.username.toLowerCase(),
  is_live: true,
  sender: event.username,
  sender_username: event.sender_username || event.username,
  content: event.type === 'file' ? event.data as FileMessageContent : (event.data.content ?? ''),
  timestamp: event.timestamp,
  avatar_url: resolveMediaUrl(event.avatar_url),
  reply_to: event.data.reply_to || null,
  reply_preview: event.reply_preview,
  is_system: event.is_system,
  system_event: event.system_event,
  sticker: event.sticker,
  poll: event.poll,
  sealed_poll: event.sealed_poll,
  contact: event.contact,
  location: event.location,
  is_deleted: event.is_deleted || false,
  delivery_error: event.delivery_error || undefined,
  forwarded_from: event.forwarded_from || null,
  signature: event.signature ?? null,
  type: event.type,
  reactions: event.reactions || [],
  reaction_counts: event.reaction_counts ?? null,
  view_count: event.view_count ?? null,
  read_by: event.read_by || [],
  ...(event.encrypted ? {
    encrypted: event.encrypted, franking: event.franking, chat_id: event.data.chat_id, mentions: event.mentions, mentions_all: event.mentions_all,
  } : {}),
});

// Inserts a message received from the server, replacing the optimistic copy (pending text or
// in-progress upload) when there is one. `onTempIdResolved` is called with the replaced optimistic id.
export const mergeIncomingMessage = (
  previous: Message[],
  incoming: Message,
  onTempIdResolved?: (tempId: EntityId) => void
): Message[] => {
  const existingIndex = previous.findIndex((message) => message.id === incoming.id);
  if (existingIndex !== -1) {
    const copy = [...previous];
    copy[existingIndex] = incoming;
    return copy;
  }

  // A server echo may arrive out of order, or have the same content/name as a
  // different send. Only its client-generated identifier identifies the draft.
  const pendingIndex = incoming.client_temp_id == null ? -1 : previous.findIndex(message =>
    !isPersistedId(message.id) && isSameSender(message, incoming) &&
    String(message.client_temp_id ?? message.id) === String(incoming.client_temp_id)
  );
  if (pendingIndex !== -1) {
    const copy = [...previous];
    const pending = copy[pendingIndex];
    onTempIdResolved?.(pending.id);
    if (pending.local_object_url) {
      window.setTimeout(() => URL.revokeObjectURL(pending.local_object_url as string), 1000);
    }
    copy[pendingIndex] = { ...incoming, client_temp_id: pending.client_temp_id ?? pending.id, is_own: pending.is_own || incoming.is_own };
    return sortMessages(copy);
  }
  return sortMessages([...previous, incoming]);
};

export const abandonUnsentMessages = (previous: Message[], releasedUploads: Set<string>, uploadNotSent: string): Message[] => {
  if (!releasedUploads.size) return previous;
  let changed = false;
  const next = previous.map((message) => {
    if (isPersistedId(message.id) || !message.is_own || !releasedUploads.has(String(message.id))) return message;
    changed = true;
    return { ...message, upload_status: 'lost' as const, delivery_error: uploadNotSent };
  });
  return changed ? next : previous;
};

export const editableText = (message: Message) => plainText(message);

export const mediaEdit = (message: Message) => {
  const content = message.encrypted && message.type === 'file' ? decryptedContent(message) : null;
  return content ? { media_content: content } : {};
};

export const applyMessageEdit = (
  previous: Message[], messageId: EntityId, content: Message['content'] | null, editedAt?: string, sealed?: Pick<Message, 'encrypted' | 'franking'>,
): Message[] =>
  previous.map((message) => {
    if (message.id !== messageId) return message;
    const nextContent = typeof message.content !== 'string' && message.content && (typeof content === 'string' || content == null)
      ? { ...message.content, caption: content || undefined }
      : content ?? message.content;
    return { ...message, content: nextContent, edited_at: editedAt || new Date().toISOString(),
      ...(sealed?.encrypted ? { encrypted: sealed.encrypted, franking: sealed.franking } : {}) };
  });

export const addReaction = (previous: Message[], messageId: EntityId, reaction: ReactionInfo): Message[] =>
  previous.map((message) => {
    if (message.id !== messageId) return message;
    const reactions = message.reactions || [];
    if (reactions.some((item) => item.user_id === reaction.user_id && item.reaction === reaction.reaction)) return message;
    const counts = message.reaction_counts ? { reaction_counts: withCountChange(message.reaction_counts, reaction.reaction, 1) } : {};
    return { ...message, reactions: [...reactions, reaction], ...counts };
  });

export const addSealedReaction = (previous: Message[], messageId: EntityId, reaction: EncryptedReaction): Message[] =>
  previous.map((message) => {
    if (message.id !== messageId) return message;
    const sealed = message.encrypted_reactions ?? [];
    if (sealed.some((item) => String(item.reaction_id) === String(reaction.reaction_id))) return message;
    return { ...message, encrypted_reactions: [...sealed, reaction], reaction_total: (message.reaction_total ?? sealed.length) + 1 };
  });

export const removeSealedReaction = (previous: Message[], messageId: EntityId, reactionId: EntityId): Message[] =>
  previous.map((message) => {
    if (message.id !== messageId) return message;
    if (message.chat_id != null) forgetSealedReaction(message.chat_id, messageId, reactionId);
    const sealed = message.encrypted_reactions ?? [];
    const kept = sealed.filter((item) => String(item.reaction_id) !== String(reactionId));
    const total = Math.max(0, (message.reaction_total ?? sealed.length) - 1);
    return { ...message, encrypted_reactions: kept, reaction_total: total };
  });

export const removeReaction = (previous: Message[], messageId: EntityId, userId: EntityId, reaction: string): Message[] =>
  previous.map((message) => {
    if (message.id !== messageId) return message;
    const reactions = message.reactions || [];
    const kept = reactions.filter((item) => !(item.user_id === userId && item.reaction === reaction));
    if (kept.length === reactions.length) return message;
    const counts = message.reaction_counts ? { reaction_counts: withCountChange(message.reaction_counts, reaction, -1) } : {};
    return { ...message, reactions: kept, ...counts };
  });

export const applyPostStats = (previous: Message[], items: PostStatsItem[]): Message[] => {
  const byId = new Map(items.map((item) => [String(item.message_id), item]));
  let changed = false;
  const next = previous.map((message) => {
    const stats = byId.get(String(message.id));
    if (!stats || message.is_deleted) return message;
    changed = true;
    return {
      ...message, view_count: stats.view_count, reaction_counts: stats.reaction_counts,
      ...(stats.comment_count === undefined ? {} : { comment_count: stats.comment_count }),
      ...(stats.comments_enabled === undefined ? {} : { comments_enabled: stats.comments_enabled }),
    };
  });
  return changed ? next : previous;
};

export const addReadReceipts = (
  previous: Message[],
  messageIds: EntityId[],
  readerUserId: EntityId,
  readAt: string,
  reader?: ReaderInfo
): Message[] => {
  if (!messageIds.length || !readerUserId) return previous;
  const readIds = new Set(messageIds);
  return previous.map((message) => {
    if (!readIds.has(message.id)) return message;
    const readBy = message.read_by || [];
    if (readBy.some((read) => read.user_id === readerUserId)) return message;
    return {
      ...message,
      read_by: [...readBy, {
        user_id: readerUserId,
        username: reader?.username,
        display_name: reader?.display_name,
        avatar_url: reader?.avatar_url,
        read_at: readAt,
      }],
    };
  });
};

const withAttachment = (item: MessageAttachment, update: MessageAttachment): MessageAttachment => (
  item.attachment_id === update.attachment_id ? { ...item, ...update, drawing: item.drawing, file_name: item.file_name } : item
);

export const applyAttachmentUpdate = (previous: Message[], update: MessageAttachment): Message[] => {
  if (!update.attachment_id) return previous;
  let changed = false;
  const next = previous.map((message) => {
    const content = message.content;
    if (!content || typeof content === 'string') return message;
    const hit = content.attachment_id === update.attachment_id || content.album?.some((item) => item.attachment_id === update.attachment_id);
    if (!hit) return message;
    changed = true;
    return {
      ...message,
      content: { ...withAttachment(content, update), caption: content.caption, album: content.album?.map((item) => withAttachment(item, update)) },
    };
  });
  return changed ? next : previous;
};
