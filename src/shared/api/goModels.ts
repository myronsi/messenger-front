import type { components } from './generated/schema';

type Schema = components['schemas'];

// Keep transport IDs as decimal strings. Converting Snowflakes to Number loses bits.
export const userModel = (user: Schema['User']) => ({
  ...user,
  account_display_name: user.display_name,
  contact_display_name: user.contact_name,
  display_name: user.contact_name || user.display_name,
  avatar_url: user.avatar_url || undefined,
  bio: user.bio || undefined,
  can_message: !user.is_deleted,
});

export const attachmentModel = (attachment: Schema['Attachment']) => ({
  attachment_id: attachment.id,
  kind: attachment.kind,
  drawing: attachment.drawing,
  file_url: attachment.url,
  file_name: attachment.filename,
  file_type: attachment.kind === 'voice' ? 'voice' : attachment.content_type,
  file_size: attachment.size,
  image_width: attachment.width || undefined,
  image_height: attachment.height || undefined,
  thumbnail_url: attachment.thumbnail_url || undefined,
  display_url: attachment.display_url || undefined,
  placeholder: attachment.placeholder || undefined,
  processing: attachment.processing || undefined,
  source_url: attachment.source_url || undefined,
  animation_url: attachment.animation_url || undefined,
  audio_title: attachment.tags?.title || undefined,
  audio_artist: attachment.tags?.artist || undefined,
  audio_album: attachment.tags?.album || undefined,
  part: attachment.part || undefined,
  audio_metadata: {
    duration: (attachment.duration_ms || 0) / 1000,
    waveform: attachment.waveform || undefined,
  },
});

const contentModel = ({ attachment, attachments, content }: Pick<Schema['Message'], 'attachment' | 'attachments' | 'content'>) => {
  const first = attachments?.[0] ?? attachment;
  if (!first) return content || '';
  return { ...attachmentModel(first), caption: content || undefined, album: attachments?.map(attachmentModel) };
};

export const stickerModel = (sticker: Schema['Sticker']) => ({
  id: sticker.id,
  pack_id: sticker.pack_id,
  pack_slug: sticker.pack_slug,
  emoji: sticker.emoji,
  image_url: sticker.image.url,
  panel_url: sticker.image.panel_url || undefined,
  message_url: sticker.image.message_url || undefined,
  is_animated: sticker.is_animated,
});

const isSticker = (item: { type: Schema['MessageType']; is_deleted: boolean }) => item.type === 'sticker' && !item.is_deleted;

const stickerFields = (message: Schema['Message']) => {
  const sticker = isSticker(message) && message.sticker ? stickerModel(message.sticker) : undefined;
  return message.encrypted
    ? { sticker: undefined, sealed_sticker: isSticker(message), cleartext_sticker: sticker }
    : { sticker, sealed_sticker: undefined, cleartext_sticker: undefined };
};

const contactModel = (contact: Schema['ContactCard']) => ({ user_id: contact.user_id, user: contact.user ? userModel(contact.user) : null });

const richModel = (message: Pick<Schema['Message'], 'poll' | 'contact' | 'location' | 'is_deleted'>) => (message.is_deleted
  ? { poll: undefined, contact: undefined, location: undefined }
  : { poll: message.poll, contact: message.contact ? contactModel(message.contact) : undefined, location: message.location });

const unsentOutgoing = (item: Schema['UnsentMessage']) => {
  if (item.type === 'poll' && item.poll) return { type: 'poll' as const, poll: item.poll };
  if (item.type === 'contact' && item.contact) return { type: 'contact' as const, contact: item.contact };
  if (item.type === 'location' && item.location) return { type: 'location' as const, location: item.location };
  return undefined;
};

const withoutLinks = (text: string | null) => (text || '').replace(/\s*https?:\/\/\S+/g, '').trim();

export const unsentModel = (item: Schema['UnsentMessage']) => ({
  type: item.type === 'file' || item.type === 'voice' ? 'file' as const : 'message' as const,
  content: item.type === 'sticker'
    ? item.content || item.sticker?.emoji || ''
    : contentModel({ attachment: item.attachments[0], attachments: item.attachments.length > 1 ? item.attachments : undefined, content: item.content }),
  sticker: item.type === 'sticker' && item.sticker ? stickerModel(item.sticker) : undefined,
  outgoing: unsentOutgoing(item),
});

const isSealedReply = (preview: Schema['ReplyPreview']) => !preview.is_deleted && !preview.removed_by_moderation && (!!preview.encrypted
  || (preview.content === null && (preview.type === 'text' || preview.type === 'sticker' || !!preview.attachment?.encrypted)));

export const replyPreviewModel = (preview: Schema['ReplyPreview']) => ({
  id: preview.id,
  sender_id: preview.sender?.id,
  sender: preview.sender?.display_name || 'System',
  sender_username: preview.sender?.username,
  timestamp: '',
  type: preview.type === 'file' || preview.type === 'voice' ? 'file' as const : 'message' as const,
  content: preview.type === 'sticker' ? preview.content || '' : preview.type === 'location' ? withoutLinks(preview.content) : contentModel(preview),
  sticker: isSticker(preview) ? { emoji: preview.content || '', image_url: preview.attachment?.url } : undefined,
  is_deleted: preview.is_deleted,
  removed_by_moderation: preview.removed_by_moderation,
  read_by: [],
  sealed_reply: isSealedReply(preview),
});

export const messageModel = (message: Schema['Message']) => ({
  ...message,
  sender_id: message.sender?.id,
  sender: message.sender?.display_name || 'System',
  sender_username: message.sender?.username,
  avatar_url: message.sender?.avatar_url || undefined,
  timestamp: message.created_at,
  type: message.type === 'file' || message.type === 'voice' ? 'file' as const : 'message' as const,
  content: message.type === 'sticker' ? message.content || message.sticker?.emoji || '' : contentModel(message),
  ...stickerFields(message),
  ...richModel(message),
  is_system: message.type === 'system',
  reply_preview: message.reply_preview ? { ...replyPreviewModel(message.reply_preview), chat_id: message.chat_id } : undefined,
  reactions: message.reactions.map(({ emoji, user_id }) => ({ reaction: emoji, user_id })),
});

export const pinnedMessageModel = (pin: Schema['PinnedMessage']) => ({
  ...pin,
  message: messageModel(pin.message),
});

export const lastMessageModel = (message: Schema['Message']) => ({
  ...messageModel(message),
  sender_id: message.sender?.id || '0',
  sender_name: message.sender?.display_name || 'System',
});

export const directChatModel =(chat: Schema['Chat']) => ({
  ...chat,
  interlocutor_id: chat.peer?.id,
  interlocutor_name: chat.peer?.username || '',
  interlocutor_display_name: chat.peer?.contact_name || chat.peer?.display_name || chat.name,
  interlocutor_is_online: chat.peer?.is_online,
  interlocutor_last_seen: chat.peer?.last_seen,
  interlocutor_deleted: chat.peer?.is_deleted || false,
  interlocutor_can_send_voice_video: chat.peer?.can_send_voice_video ?? true,
  avatar_url: chat.avatar_url || undefined,
  first_unread_message_id: chat.first_unread_message_id ?? null,
  last_read_message_id: chat.last_read_message_id ?? null,
  last_message: chat.last_message ? lastMessageModel(chat.last_message) : null,
});

export const groupChatModel = (chat: Schema['Chat']) => ({
  ...directChatModel(chat),
  chat_id: chat.id,
});

type GroupInput = Omit<Schema['Group'], 'public_name' | 'group_mode' | 'member_count'>
  & { public_name?: string | null; group_mode?: Schema['GroupMode']; member_count?: number };

export const groupModel = (group: GroupInput) => {
  const owner = group.members.find(({ user }) => user.id === group.owner_id)?.user;
  return {
    ...group,
    chat_id: group.id,
    owner_username: owner?.username,
    owner_display_name: owner?.display_name,
    description: group.description || undefined,
    avatar_url: group.avatar_url || undefined,
    current_user_role: group.my_role,
    participants: group.members.map(({ user, role }) => ({ ...userModel(user), role })),
  };
};
