import type { Translations } from '@/shared/contexts/LanguageContext';
import { toast } from '@/shared/ui/sonner';
import type { ShowError } from './types';

interface RefusedEvent {
  code?: string;
  field?: string;
  message?: string;
  operation?: string;
}

const ENCRYPTION_ERRORS = new Set(['chat_encrypted', 'chat_not_encrypted']);
const REACTION_OPERATIONS = new Set(['reaction_add', 'reaction_remove']);

export const errorText = (event: RefusedEvent, translations: Translations) => {
  if (event.field === 'voice_video_messages') return translations.voiceVideoBlocked;
  return event.code && ENCRYPTION_ERRORS.has(event.code) ? translations.messageEncryptionChanged : event.message;
};

export const reactionErrorText = (event: RefusedEvent, translations: Translations) => {
  if (!event.operation || !REACTION_OPERATIONS.has(event.operation)) return null;
  if (event.code === 'limit_reached') return translations.reactionLimit;
  return event.code && ENCRYPTION_ERRORS.has(event.code) ? translations.reactionEncryptionChanged : null;
};

export const showOperationError = (event: RefusedEvent, translations: Translations, showModal: ShowError) => {
  const reactionText = reactionErrorText(event, translations);
  if (reactionText) toast.error(reactionText);
  else if (event.code !== 'account_restricted') showModal({ type: 'error', message: errorText(event, translations) ?? '' });
};
