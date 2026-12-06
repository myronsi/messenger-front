import type React from 'react';
import type { EntityId } from '@/shared/api/entityId';
import { LockKeyhole } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import type { FileTypeConfig } from '@/shared/contexts/fileTypesConfig';
import type { ViewerImageInfo } from '@/shared/ui/image-viewer';
import type { Message } from '../model/types';
import { encryptedNotice, useMessageEnvelope } from '../model/encryptedMessage';
import { MessageTextBody } from './MessageTextBody';
import { EncryptedFiles } from './EncryptedFiles';

interface EncryptedMessageTextProps {
  message: Message;
  trailing?: React.ReactNode;
  isMobile?: boolean;
  getFileTypeConfig?: (fileName: string) => FileTypeConfig | undefined;
  isMine?: boolean;
  onPlayAudio?: (id: EntityId, startAt?: number) => void;
  viewerInfo?: ViewerImageInfo;
}

export const EncryptedMessageText: React.FC<EncryptedMessageTextProps> = ({
  message, trailing, isMobile = false, getFileTypeConfig = () => undefined, isMine = false, onPlayAudio, viewerInfo,
}) => {
  const { translations } = useLanguage();
  const state = useMessageEnvelope(message);
  if (state?.kind === 'text' && state.content) {
    return (
      <EncryptedFiles message={message} content={state.content} isMobile={isMobile} getFileTypeConfig={getFileTypeConfig} trailing={trailing}
        isMine={isMine} onPlayAudio={onPlayAudio} viewerInfo={viewerInfo} />
    );
  }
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
