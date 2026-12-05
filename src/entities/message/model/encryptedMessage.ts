import type { Translations } from '@/shared/contexts/LanguageContext';
import { envelopeText, useEnvelopeText, type EnvelopeText, type EnvelopeToRead } from '@/shared/lib/encryptedText';
import { mediaPreview } from './encryptedMedia';
import type { Message } from './types';

type Readable = Pick<Message, 'id' | 'encrypted' | 'chat_id' | 'sender_id' | 'timestamp' | 'is_deleted'>;

export const envelopeOf = (message: Readable | undefined | null): EnvelopeToRead | null => (
  message?.encrypted && !message.is_deleted && message.chat_id != null && message.sender_id != null
    ? {
      chatId: String(message.chat_id), senderId: String(message.sender_id), messageId: String(message.id),
      sentAt: message.timestamp, envelope: message.encrypted,
    }
    : null
);

export const useMessageEnvelope = (message: Readable | undefined | null) => useEnvelopeText(envelopeOf(message));

export const encryptedNotice = (state: EnvelopeText, translations: Translations) => {
  switch (state.kind) {
    case 'text': return state.text;
    case 'waiting': return translations.encryptedWaiting;
    case 'unverified': return translations.encryptedUnverified;
    case 'failed': return translations.encryptedFailed;
    default: return translations.encryptedMessage;
  }
};

export const encryptedPreview = (message: Pick<Message, 'content'>, state: EnvelopeText, translations: Translations) => (
  state.kind === 'text' && state.content
    ? mediaPreview(message, state.content, state.text, translations) || translations.fileMessagePreview
    : encryptedNotice(state, translations)
);

export const decryptedText = (message: Readable | undefined | null): string | null => {
  const read = envelopeOf(message);
  if (!read) return null;
  const state = envelopeText(read);
  return state.kind === 'text' ? state.text : null;
};

export const decryptedPreview = (message: Readable & Pick<Message, 'content'>, translations: Translations) => {
  const read = envelopeOf(message);
  return read ? encryptedPreview(message, envelopeText(read), translations) : null;
};

export const plainText = (message: Message) => {
  if (message.encrypted) return decryptedText(message) ?? '';
  return typeof message.content === 'string' ? message.content : message.content?.caption || '';
};
