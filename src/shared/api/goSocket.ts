import type { SocketSender } from '@/shared/api/realtime';
import { getApiBaseUrl } from '@/shared/api/config';
import type { ClientEvent, ServerEvent } from '@myronsi/messenger-api';
import type { EntityId } from './entityId';
import { attachmentModel, groupModel, messageModel } from './goModels';
import type { components } from './generated/schema';

type Schema = components['schemas'];
interface ReactionData {
  message_id: EntityId; reaction?: Schema['Reaction']; encrypted_reaction?: Schema['EncryptedReaction']; reaction_id?: EntityId; user_id?: EntityId;
}
interface PollUpdatedData { message_id: EntityId; poll?: Schema['Poll']; sealed_poll?: Schema['SealedPoll'] }

export const isGoApi = () => /\/api\/v2\/?$/.test(String(getApiBaseUrl()));

interface OutgoingEvent {
  type: string;
  client_temp_id?: EntityId; message_id?: EntityId; reply_to?: EntityId | null;
  content?: string; reaction?: string; emoji?: string; reaction_id?: EntityId;
  encrypted?: unknown; franking_commitment?: string; mentions?: EntityId[];
}
const textBody = (raw: OutgoingEvent) => (raw.encrypted
  ? {
    encrypted: raw.encrypted, ...(raw.franking_commitment ? { franking_commitment: raw.franking_commitment } : {}),
    ...(raw.mentions?.length ? { mentions: raw.mentions.map(String) } : {}),
  }
  : { content: raw.content });

const OPERATION_ID = /^op:([a-z_]+):/;

const operationOf = (clientTempId: string) => {
  const operation = OPERATION_ID.exec(clientTempId)?.[1];
  return operation ? { operation } : {};
};

export const goClientEvent = (raw: OutgoingEvent, chatId: EntityId): ClientEvent => {
  const generatedId = raw.type === 'message' ? crypto.randomUUID() : `op:${raw.type}:${crypto.randomUUID()}`;
  const envelope = { type: raw.type, chat_id: String(chatId), client_temp_id: String(raw.client_temp_id ?? generatedId) };
  const messageId = raw.message_id === undefined ? undefined : String(raw.message_id);
  let data: Record<string, unknown>;
  switch (raw.type) {
    case 'message': data = { type: 'text', ...textBody(raw), reply_to: raw.reply_to ? String(raw.reply_to) : null }; break;
    case 'edit': data = { message_id: messageId, ...textBody(raw) }; break;
    case 'delete': data = { message_id: messageId, scope: 'everyone' }; break;
    case 'reaction_add': data = raw.encrypted
      ? { message_id: messageId, encrypted: raw.encrypted, ...(raw.franking_commitment ? { franking_commitment: raw.franking_commitment } : {}) }
      : { message_id: messageId, emoji: raw.reaction || raw.emoji };
      break;
    case 'reaction_remove': data = raw.reaction_id !== undefined
      ? { message_id: messageId, reaction_id: String(raw.reaction_id) }
      : { message_id: messageId, emoji: raw.reaction || raw.emoji };
      break;
    case 'resend': data = { message_id: messageId }; break;
    default: throw new Error(`Unsupported outgoing event: ${raw.type}`);
  }
  return { ...envelope, data } as ClientEvent;
};

export const adaptSocketSender = (socket: SocketSender, chatId: EntityId) => {
  if (!isGoApi()) return socket;
  const send = socket.send.bind(socket);
  socket.send = (payload) => {
    if (typeof payload !== 'string') throw new Error('Expected JSON WebSocket event');
    send(JSON.stringify(goClientEvent(JSON.parse(payload), chatId)));
  };
  return socket;
};

const pollCountsEvent = (data: { [key: string]: unknown }) => {
  const { message_id: messageId, version, total_voters: totalVoters, option_counts: counts } = data;
  if (typeof messageId !== 'string' || typeof version !== 'number' || typeof totalVoters !== 'number') return null;
  if (!Array.isArray(counts) || !counts.every((count) => typeof count === 'number')) return null;
  return { type: 'poll_counts', message_id: messageId, version, total_voters: totalVoters, option_counts: counts as number[] };
};

export const goServerEvent = (event: ServerEvent, chatId: EntityId): unknown => {
  if (event.chat_id !== null && event.chat_id !== String(chatId)) return null;
  switch (event.type) {
    case 'ack': return typeof event.data.message_id === 'string'
      ? { type: 'ack', message_id: event.data.message_id, client_temp_id: event.client_temp_id, timestamp: event.data.created_at }
      : null;
    case 'message': {
      const message = messageModel(event.data.message);
      return { ...message, type: message.type, username: message.sender, sender_username: message.sender_username,
        data: { message_id: message.id, chat_id: event.chat_id, reply_to: message.reply_to,
          client_temp_id: message.client_temp_id, ...(typeof message.content === 'string' ? { content: message.content } : message.content) } };
    }
    case 'edit': {
      const edited = messageModel(event.data.message);
      return {
        type: 'edit', message_id: event.data.message.id, new_content: event.data.message.content,
        encrypted: edited.encrypted, franking: edited.franking, timestamp: event.data.message.edited_at,
      };
    }
    case 'delete': {
      const data: { message_id: string; removed_by_moderation?: boolean; moderation_reason?: { code: string; text: string } } = event.data;
      return data.removed_by_moderation
        ? { type: 'delete', message_id: data.message_id, removed_by_moderation: true, moderation_reason: data.moderation_reason ?? null }
        : { type: 'delete', message_id: data.message_id };
    }
    case 'reaction_add': case 'reaction_remove': {
      const { message_id: messageId, reaction, encrypted_reaction: sealed, reaction_id: reactionId, user_id: userId } = event.data as unknown as ReactionData;
      if (sealed) return { type: event.type, message_id: messageId, user_id: sealed.user_id, encrypted_reaction: sealed };
      if (reactionId !== undefined && userId !== undefined) return { type: event.type, message_id: messageId, user_id: userId, reaction_id: reactionId };
      return reaction ? { type: event.type, message_id: messageId, user_id: reaction.user_id, reaction: reaction.emoji } : null;
    }
    case 'read': return { type: 'is_read', message_id: event.data.message_id, user_id: event.data.user_id, read_at: event.data.read_at };
    case 'error': if (!event.client_temp_id) return null;
      return event.client_temp_id.startsWith('op:')
      ? { type: 'error', message: event.data.message || event.data.code, operation_error: true, ...operationOf(event.client_temp_id), code: event.data.code }
      : { type: 'error', message: event.data.message || event.data.code, message_id: event.client_temp_id, code: event.data.code, field: event.data.field };
    case 'group_updated': return { type: 'group_updated', group: groupModel(event.data.group) };
    case 'chat_deleted': return { type: 'chat_deleted', chat_id: event.chat_id };
    case 'history_cleared': return { type: 'history_cleared', before_message_id: event.data.before_message_id };
    case 'attachment_updated': return { type: 'attachment_updated', attachment: attachmentModel(event.data.attachment) };
    case 'poll_updated': {
      const { message_id: messageId, poll, sealed_poll: sealed } = event.data as PollUpdatedData;
      return { type: 'poll_updated', message_id: messageId, poll, sealed_poll: sealed };
    }
    case 'post_stats': return { type: 'post_stats', items: event.data.items };
    case 'poll_counts': return pollCountsEvent(event.data);
    default: return null;
  }
};
