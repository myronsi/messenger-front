import type React from 'react';
import { LockKeyhole } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import type { Message } from '../model/types';
import { encryptedNotice, useMessageEnvelope } from '../model/encryptedMessage';
import { MessageTextBody } from './MessageTextBody';

interface EncryptedMessageTextProps {
  message: Message;
  trailing?: React.ReactNode;
}

export const EncryptedMessageText: React.FC<EncryptedMessageTextProps> = ({ message, trailing }) => {
  const { translations } = useLanguage();
  const state = useMessageEnvelope(message);
  if (state?.kind === 'text') {
    return (
      <>
        <MessageTextBody text={state.text} trailing={trailing} mentionsAll={message.mentions_all} />
        {!state.confirmed && <span data-testid="encrypted-unconfirmed" className="mt-1 block text-xs opacity-70">{translations.encryptedUnconfirmed}</span>}
      </>
    );
  }
  return (
    <span data-testid="encrypted-pending" className="inline-flex items-center gap-1.5 italic opacity-75">
      <LockKeyhole aria-hidden className="h-3.5 w-3.5 shrink-0" />
      {encryptedNotice(state ?? { kind: 'reading' }, translations)}
      {trailing}
    </span>
  );
};
