import type { Translations } from '@/shared/contexts/LanguageContext';
import { problemStatus } from '@/shared/api/problem';
import { EncryptionUnavailable } from '@/shared/lib/encryptedText';
import { modeConflict } from './firstMessage';

export type DirectDraftReason = 'self' | 'blocked' | 'privacy' | null;

export const deliveryBlockedText = (reason: DirectDraftReason, translations: Translations) => {
  if (reason === 'blocked') return translations.messageNotDeliveredBlocked || "This message could not be delivered due to the recipient's privacy settings.";
  if (reason === 'self') return translations.messageNotDeliveredSelf || 'This message cannot be sent to yourself.';
  return translations.messageNotDeliveredPrivacy || 'This message cannot be received due to the user privacy settings.';
};

export const previewFailureText = (error: unknown, reason: DirectDraftReason, translations: Translations) => {
  if (error instanceof EncryptionUnavailable) return translations.messageNotEncrypted;
  if (modeConflict(error)) return translations.messageEncryptionChanged || "This chat's encryption changed while the message was being sent. Try again.";
  if (problemStatus(error) === 403) return deliveryBlockedText(reason, translations);
  return translations.messageNotSent || "This message wasn't sent. Check your connection and try again.";
};
