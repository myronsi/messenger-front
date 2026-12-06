import React from 'react';
import type { EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import type { SystemEventInfo } from '../model/types';
import { systemEventText } from '../model/systemEvents';
import { useMessageChatId } from '../model/messageChat';
import { requestDeleteOlder } from '../model/olderHistoryRequest';
import { EmojiText } from '@/shared/ui/CustomEmoji';

interface SystemMessageLineProps {
  event: SystemEventInfo;
  isMe: (id?: EntityId | null) => boolean;
  hasOlder?: boolean;
}

const EncryptionLine = ({ hasOlder }: { hasOlder: boolean }) => {
  const { translations } = useLanguage();
  const chatId = useMessageChatId();
  return (
    <div data-testid="system-message" data-encryption-line={hasOlder ? 'older' : 'all'} className="motion-message flex justify-center px-4">
      <p className="max-w-[85%] rounded-2xl bg-accent/80 px-3 py-1 text-center text-xs text-accent-foreground">
        {hasOlder ? translations.encryptionLineOlder : translations.encryptionLineAll}
        {hasOlder && chatId !== undefined && (
          <button type="button" onClick={() => requestDeleteOlder(chatId)}
            className="ml-1 rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            {translations.chatCleanup.older.action}
          </button>
        )}
      </p>
    </div>
  );
};

const SystemMessageLine: React.FC<SystemMessageLineProps> = ({ event, isMe, hasOlder = false }) => {
  const { translations } = useLanguage();
  if (event.kind === 'encryption_enabled') return <EncryptionLine hasOlder={hasOlder} />;
  return (
    <div data-testid="system-message" className="motion-message flex justify-center px-4">
      <div className="max-w-[85%] rounded-full bg-accent/80 px-3 py-1 text-center text-xs text-accent-foreground">
        <EmojiText text={systemEventText(event, translations, isMe)} />
      </div>
    </div>
  );
};

export default SystemMessageLine;
