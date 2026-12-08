import type { EntityId } from '@/shared/api/entityId';
import { isPersistedId } from '@/shared/api/entityId';
import type {
  EncryptedReaction, FileMessageContent, ForwardedFrom, Message, MessageAttachment, MessagePoll, MessageSticker, ReactionCountInfo, ReactionInfo,
  ReadReceiptInfo, RichFields, SealedPoll, SystemEventInfo,
} from '@/entities/message';

export interface NewMessageEvent extends Omit<RichFields, 'outgoing'> {
  type: 'message' | 'file';
  data: {
    message_id: EntityId;
    chat_id?: EntityId;
    client_temp_id?: EntityId | null;
    reply_to?: EntityId | null;
    content?: string;
  } & Partial<FileMessageContent>;
  sender_id?: EntityId;
  username: string;
  sender_username?: string;
  avatar_url?: string | null;
  timestamp: string;
  is_deleted?: boolean;
  delivery_error?: string;
  forwarded_from?: ForwardedFrom | null;
  signature?: string | null;
  reply_preview?: Message;
  is_system?: boolean;
  system_event?: SystemEventInfo;
  sticker?: MessageSticker;
  reactions?: ReactionInfo[];
  reaction_counts?: ReactionCountInfo[] | null;
  view_count?: number | null;
  read_by?: ReadReceiptInfo[];
  encrypted?: Message['encrypted'];
  franking?: Message['franking'];
  mentions?: Message['mentions'];
  mentions_all?: boolean;
}

export interface EditEvent {
  type: 'edit';
  message_id: EntityId;
  new_content: string | FileMessageContent;
  encrypted?: Message['encrypted'];
  franking?: Message['franking'];
  timestamp?: string;
}

export interface AckEvent {
  type: 'ack';
  message_id: EntityId;
  client_temp_id: EntityId;
  timestamp?: string;
}

export interface DeleteEvent {
  type: 'delete';
  message_id: EntityId;
  removed_by_moderation?: boolean;
  moderation_reason?: { code: string; text: string } | null;
}

export interface ReactionAddEvent {
  type: 'reaction_add';
  message_id: EntityId;
  user_id: EntityId;
  username?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  reaction?: string;
  encrypted_reaction?: EncryptedReaction;
}

export interface ReactionRemoveEvent {
  type: 'reaction_remove';
  message_id: EntityId;
  user_id: EntityId;
  reaction?: string;
  reaction_id?: EntityId;
}

interface ReaderFields {
  username?: string;
  display_name?: string;
  avatar_url?: string;
  user_id?: EntityId;
  reader_user_id?: EntityId;
  read_at?: string;
  timestamp?: string;
}

export interface ReadEvent extends ReaderFields {
  type: 'is_read' | 'chat_list_read';
  id?: EntityId;
  message_id?: EntityId;
}

export interface ReadBatchEvent extends ReaderFields {
  type: 'chat_read_batch';
  message_ids?: EntityId[];
}

export interface ErrorEvent {
  type: 'error';
  message?: string;
  message_id?: EntityId;
  operation_error?: boolean;
  operation?: string;
  code?: string;
  field?: string;
}

export interface ChatDeletedEvent {
  type: 'chat_deleted';
  chat_id?: EntityId;
}

export interface HistoryClearedEvent {
  type: 'history_cleared';
  before_message_id: EntityId;
}

export interface PresenceUpdateEvent {
  type: 'presence_update';
  username?: string;
  is_online?: boolean;
  last_seen?: string | null;
}

export interface GroupUpdatedEvent {
  type: 'group_updated';
  group?: { chat_id?: EntityId; participants?: unknown[] };
  removed_username?: string;
}

export interface GroupInviteEvent {
  type: 'group_invite_rejected' | 'group_invite_approved';
  chat_id?: EntityId;
}

export interface PollUpdatedEvent {
  type: 'poll_updated';
  message_id: EntityId;
  poll?: MessagePoll;
  sealed_poll?: SealedPoll;
}

export interface PollCountsEvent {
  type: 'poll_counts';
  message_id: EntityId;
  version: number;
  total_voters: number;
  option_counts: number[];
}

export interface PostStatsItem {
  message_id: EntityId;
  view_count: number;
  reaction_counts: ReactionCountInfo[];
  comment_count?: number;
  comments_enabled?: boolean;
}

export interface PostStatsEvent {
  type: 'post_stats';
  items: PostStatsItem[];
}

export interface AttachmentUpdatedEvent {
  type: 'attachment_updated';
  attachment: MessageAttachment;
}

// Any event type this client does not handle; keeps the union closed so `switch` narrows properly.
export interface UnknownEvent {
  type: 'unknown';
  rawType: string;
}

export type ServerEvent =
  | AckEvent
  | NewMessageEvent
  | EditEvent
  | DeleteEvent
  | ReactionAddEvent
  | ReactionRemoveEvent
  | ReadEvent
  | ReadBatchEvent
  | ErrorEvent
  | ChatDeletedEvent
  | HistoryClearedEvent
  | PresenceUpdateEvent
  | GroupUpdatedEvent
  | GroupInviteEvent
  | AttachmentUpdatedEvent
  | PollUpdatedEvent
  | PollCountsEvent
  | PostStatsEvent
  | UnknownEvent;

const KNOWN_TYPES = new Set<string>([
  'ack',
  'message', 'file', 'edit', 'delete', 'reaction_add', 'reaction_remove', 'is_read', 'chat_list_read',
  'chat_read_batch', 'error', 'chat_deleted', 'presence_update', 'group_updated', 'group_invite_rejected',
  'group_invite_approved', 'history_cleared', 'attachment_updated', 'poll_updated', 'poll_counts', 'post_stats',
]);

const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
);

// Validates the envelope of a raw socket payload; returns null for anything that is not an event object.
export const parseServerEvent = (raw: unknown): ServerEvent | null => {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null;
  if (!KNOWN_TYPES.has(raw.type)) return { type: 'unknown', rawType: raw.type };
  if (raw.type === 'message' || raw.type === 'file') {
    if (!isRecord(raw.data) || !['string', 'number'].includes(typeof raw.data.message_id) || !isPersistedId(raw.data.message_id as EntityId)) return null;
  }
  return raw as unknown as ServerEvent;
};
