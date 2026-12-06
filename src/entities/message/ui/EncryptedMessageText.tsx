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
import { LocationMessage } from './LocationMessage';
import { SealedContact } from './SealedContact';
import { sealedContactId, sealedLocation, STICKER_MSGTYPE } from '../model/sealedContent';
import { REACTION_MSGTYPE } from '../model/encryptedReactions';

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
  const content = state?.kind === 'text' ? state.content : undefined;
  const location = content ? sealedLocation(content) : null;
  if (location) return <LocationMessage location={location} isMine={isMine} drawn />;
  const contactId = content ? sealedContactId(content) : null;
  if (contactId) return <SealedContact userId={contactId} isMine={isMine} />;
  if (state?.kind === 'text' && content?.msgtype === STICKER_MSGTYPE) return <MessageTextBody text={state.text} trailing={trailing} />;
  if (state?.kind === 'text' && state.content && state.content.msgtype !== REACTION_MSGTYPE) {
    return (
      <EncryptedFiles message={message} content={state.content} isMobile={isMobile} getFileTypeConfig={getFileTypeConfig} trailing={trailing}
        isMine={isMine} onPlayAudio={onPlayAudio} viewerInfo={viewerInfo} />
    );
  }
  if (state?.kind === 'text' && !state.content) {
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
      {encryptedNotice(state?.kind === 'text' ? { kind: 'failed' } : state ?? { kind: 'reading' }, translations)}
      {trailing}
    </span>
  );
};
