import { apiClient } from '@/shared/api/client';
import { contractData } from '@/shared/api/tasks';
import { createTempMessageId } from '@/shared/api/tempMessageId';
import type { EntityId } from '@/shared/api/entityId';
import type { Translations } from '@/shared/contexts/LanguageContext';
import type { components } from '@/shared/api/generated/schema';
import {
  contactContent, locationContent, richFields, richSendBody, richSummary, stickerContent, type Message, type MessageSticker, type RichSend,
} from '@/entities/message';
import type { EncryptPoll, SealContent } from './encryptedSend';
import type { Sticker } from '@/entities/sticker';
import { createOptimisticMessage } from './optimisticMessage';
import { mergeIncomingMessage } from './messageUpdates';
import { createdMessage } from './unsentMessages';
import type { SetMessages } from './types';

interface StickerSenderOptions {
  chatId: EntityId;
  username: string;
  senderId: () => EntityId | undefined;
  setMessages: SetMessages;
  takeReply: () => Message | null;
  markMessageFailed: (messageId: EntityId, message?: string) => void;
  notSent: () => string;
  richNotSent?: (send: RichSend) => string;
  seal?: () => SealContent | undefined;
  encryptPoll?: EncryptPoll;
}

export const messageSticker = (sticker: Sticker): MessageSticker => ({
  id: sticker.id,
  pack_id: sticker.pack_id,
  pack_slug: sticker.pack_slug,
  emoji: sticker.emoji,
  image_url: sticker.image.url,
  panel_url: sticker.image.panel_url || undefined,
  message_url: sticker.image.message_url || undefined,
  is_animated: sticker.is_animated,
});

type SendRequest = components['schemas']['SendMessageRequest'];
type SendBody = Omit<SendRequest, 'client_temp_id' | 'reply_to'> | ReturnType<typeof richSendBody> | Record<string, unknown>;

const RICH_WORDS = { poll: 'polls', contact: 'contactShare', location: 'locationShare' } as const;

export const richNotSentText = (send: RichSend, translations: Translations) => translations[RICH_WORDS[send.type]].notSent;

const PRIVACY_DETAIL = /block|privacy|allow|permission/i;

const privacyDetail = (error: unknown) => {
  const detail = (error as { data?: { detail?: unknown } } | null)?.data?.detail;
  return typeof detail === 'string' && PRIVACY_DETAIL.test(detail) ? detail : undefined;
};

export const createStickerSender = ({
  chatId, username, senderId, setMessages, takeReply, markMessageFailed, notSent, richNotSent, seal, encryptPoll,
}: StickerSenderOptions) => {
  const deliver = async (tempId: EntityId, body: SendBody | (() => Promise<SendBody>), replyTo: EntityId | null | undefined, failure: () => string) => {
    try {
      const created = contractData(await apiClient.POST('/chats/{chat_id}/messages', {
        params: { path: { chat_id: String(chatId) } },
        body: { ...(typeof body === 'function' ? await body() : body), client_temp_id: String(tempId), ...(replyTo != null ? { reply_to: String(replyTo) } : {}) } as SendRequest,
      }));
      const saved = createdMessage(created);
      if (saved) setMessages((previous) => mergeIncomingMessage(previous, saved));
    } catch (error) {
      markMessageFailed(tempId, privacyDetail(error) ?? failure());
    }
  };

  const post = async (tempId: EntityId, sticker: MessageSticker, replyTo?: EntityId | null) => {
    if (sticker.id == null) return;
    const stickerId = String(sticker.id);
    const sealer = seal?.();
    await deliver(tempId, sealer
      ? async () => ({ type: 'sticker', sticker_id: stickerId, ...(await sealer(sticker.emoji, stickerContent(stickerId, sticker.emoji))) })
      : { type: 'sticker', sticker_id: stickerId }, replyTo, notSent);
  };

  const sealedRich = async (sealer: SealContent, send: RichSend): Promise<SendBody> => {
    if (send.type === 'poll') throw new Error('polls in encrypted chats are sealed polls');
    const content = send.type === 'contact' ? contactContent(send.contact.user_id) : locationContent(send.location);
    return { type: 'text', ...(await sealer(content.body, content)) };
  };

  const postRich = (tempId: EntityId, send: RichSend, replyTo?: EntityId | null) => {
    const failure = () => richNotSent?.(send) ?? notSent();
    if (send.type === 'poll' && encryptPoll) return deliver(tempId, () => encryptPoll(send.poll), replyTo, failure);
    const sealer = seal?.();
    return deliver(tempId, sealer ? () => sealedRich(sealer, send) : richSendBody(send), replyTo, failure);
  };

  const resend = (tempId: EntityId, message: Message) => {
    if (message.outgoing) return postRich(tempId, message.outgoing, message.reply_to);
    if (message.sticker) return post(tempId, message.sticker, message.reply_to);
    return undefined;
  };

  const sendRich = (send: RichSend) => {
    const tempId = createTempMessageId();
    const reply = takeReply();
    setMessages((previous) => [...previous, createOptimisticMessage(tempId, username, senderId(), {
      type: 'message', content: richSummary(send), reply_to: reply?.id ?? null, ...richFields(send),
    })]);
    void postRich(tempId, send, reply?.id);
  };

  const send = (sticker: Sticker) => {
    const tempId = createTempMessageId();
    const reply = takeReply();
    const content = messageSticker(sticker);
    setMessages((previous) => [...previous, createOptimisticMessage(tempId, username, senderId(), {
      type: 'message', content: sticker.emoji, reply_to: reply?.id ?? null, sticker: content,
    })]);
    void post(tempId, content, reply?.id);
  };

  return { send, post, sendRich, resend };
};
