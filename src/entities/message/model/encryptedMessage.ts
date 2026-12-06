import type { EntityId } from '@/shared/api/entityId';
import type { components } from '@/shared/api/generated/schema';
import type { Translations } from '@/shared/contexts/LanguageContext';
import { getE2eeSetupState, useE2eeSetupState } from '@/shared/lib/e2eeSetupState';
import { envelopeText, useEnvelopeText, type EnvelopeText, type EnvelopeToRead } from '@/shared/lib/encryptedText';
import { POLL_MSGTYPE } from '@/shared/e2eePolls';
import { mediaPreview } from './encryptedMedia';
import { sealedLabel } from './sealedContent';
import { REACTION_MSGTYPE } from './encryptedReactions';
import type { Message } from './types';

type Readable = Pick<Message, 'id' | 'encrypted' | 'chat_id' | 'sender_id' | 'timestamp' | 'is_deleted'>;

export const envelopeOf = (message: Readable | undefined | null): EnvelopeToRead | null => (
  message?.encrypted && !message.is_deleted && message.chat_id != null && message.sender_id != null
    ? {
      chatId: String(message.chat_id), senderId: String(message.sender_id), messageId: message.id == null ? '' : String(message.id),
      sentAt: message.timestamp, envelope: message.encrypted,
    }
    : null
);

export const useMessageEnvelope = (message: Readable | undefined | null) => {
  useE2eeSetupState();
  return useEnvelopeText(envelopeOf(message));
};

const needsSetup = (state: EnvelopeText) => (state.kind === 'waiting' || state.kind === 'unavailable') && getE2eeSetupState() === 'needed';

export const encryptedNotice = (state: EnvelopeText, translations: Translations) => {
  if (needsSetup(state)) return translations.groupEncryption.readNeedsSetup;
  switch (state.kind) {
    case 'text': return state.text;
    case 'waiting': return translations.encryptedWaiting;
    case 'unverified': return translations.encryptedUnverified;
    case 'failed': return translations.encryptedFailed;
    default: return translations.encryptedMessage;
  }
};

export const encryptedPreview = (message: Pick<Message, 'content'>, state: EnvelopeText, translations: Translations) => {
  if (state.kind !== 'text' || !state.content || state.content.msgtype === POLL_MSGTYPE) return encryptedNotice(state, translations);
  if (state.content.msgtype === REACTION_MSGTYPE) return translations.encryptedFailed;
  return sealedLabel(state.content, state.text, translations)
    ?? (mediaPreview(message, state.content, state.text, translations) || translations.fileMessagePreview);
};

export const decryptedText = (message: Readable | undefined | null): string | null => {
  const read = envelopeOf(message);
  if (!read) return null;
  const state = envelopeText(read);
  return state.kind === 'text' ? state.text : null;
};

export const decryptedContent = (message: Readable | undefined | null) => {
  const read = envelopeOf(message);
  const state = read ? envelopeText(read) : null;
  return state?.kind === 'text' ? state.content ?? null : null;
};

export const encryptedEditable = (message: Readable & Pick<Message, 'type'>) => (
  decryptedText(message) !== null && (message.type === 'message' ? decryptedContent(message) === null : message.type === 'file' && decryptedContent(message) !== null)
);

export const decryptedPreview = (message: Readable & Pick<Message, 'content'>, translations: Translations) => {
  const read = envelopeOf(message);
  return read ? encryptedPreview(message, envelopeText(read), translations) : null;
};

type FrankedMessage = components['schemas']['FrankedMessage'];

const FRANKED_REACH = 5;
const FRANKED_SCAN = 50;

export const frankedOf = (message: Message): FrankedMessage | null => {
  const read = message.franking ? envelopeOf(message) : null;
  const state = read ? envelopeText(read) : null;
  if (state?.kind !== 'text' || !state.frankingKey || state.frankingCommitment !== message.franking?.commitment) return null;
  const content = state.content ?? state.header;
  return { message_id: String(message.id), ...(content ? { content } : { text: state.text }), franking_key: state.frankingKey };
};

const franked = (messages: Message[]) => messages.map(frankedOf).filter((entry): entry is FrankedMessage => entry !== null);

export const frankedAround = (messages: Message[], messageId: EntityId): FrankedMessage[] => {
  const index = messages.findIndex((message) => String(message.id) === String(messageId));
  if (index < 0) return [];
  const reported = frankedOf(messages[index]);
  return [
    ...franked(messages.slice(Math.max(0, index - FRANKED_SCAN), index)).slice(-FRANKED_REACH),
    ...(reported ? [reported] : []),
    ...franked(messages.slice(index + 1, index + 1 + FRANKED_SCAN)).slice(0, FRANKED_REACH),
  ];
};

export const plainText = (message: Message) => {
  if (message.encrypted) return decryptedText(message) ?? '';
  return typeof message.content === 'string' ? message.content : message.content?.caption || '';
};
