import React from 'react';
import {
  Check, CheckCheck, Clock, Clock1, Clock2, Clock3, Clock4, Clock5, Clock6,
  Clock7, Clock8, Clock9, Clock10, Clock11, Clock12,
} from 'lucide-react';
import { isPersistedId, type EntityId } from '@/shared/api/entityId';
import type { Translations } from '@/shared/contexts/LanguageContext';
import type { Message } from '../model/types';
import { IMPORT_SOURCE_NAMES } from '../model/importSourceName';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { History } from 'lucide-react';
import { PostViews } from './PostViews';
import { MessageUnconfirmedSender } from './UnconfirmedSender';

const importedLabel = (message: Message, translations: Translations) => (message.import ? fillTemplate(translations.chatImport.importedFrom, {
  source: IMPORT_SOURCE_NAMES[message.import.source],
  date: new Date(message.import.original_at ?? message.timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
}) : null);

const clockIcons = [Clock1, Clock2, Clock3, Clock4, Clock5, Clock6, Clock7, Clock8, Clock9, Clock10, Clock11, Clock12];

const UploadClockStatus: React.FC<{ progress?: number; animated: boolean }> = ({ progress, animated }) => {
  const [clockIndex, setClockIndex] = React.useState(0);
  React.useEffect(() => {
    if (!animated) return undefined;
    const interval = window.setInterval(() => setClockIndex((current) => (current + 1) % clockIcons.length), 95);
    return () => window.clearInterval(interval);
  }, [animated]);
  const ClockIcon = clockIcons[clockIndex];
  return (
    <span className="inline-flex items-center gap-0.5">
      <ClockIcon size={14} className="transition-opacity duration-75" />
      {typeof progress === 'number' && <span className="tabular-nums">{Math.max(1, Math.min(99, progress))}%</span>}
    </span>
  );
};

interface MessageTimeProps {
  message: Message;
  time: string;
  isMine: boolean;
  isGroup: boolean;
  isUploading: boolean;
  userId: EntityId;
  translations: Translations;
  onOpenReadStatus?: (message: Message) => void;
  interactive?: boolean;
}

const MessageTime: React.FC<MessageTimeProps> = ({
  message, time, isMine, isGroup, isUploading, userId, translations, onOpenReadStatus, interactive = true,
}) => {
  const isRead = message.read_by?.some((reader) => reader.user_id !== userId);
  const isPending = !isUploading && !isPersistedId(message.id);
  const statusLabel = isUploading ? translations.uploading
    : isPending ? translations.messageSending : isRead ? translations.messageRead : translations.messageSent;
  const status = isUploading ? <UploadClockStatus progress={message.upload_progress} animated={interactive} /> : isPending ? (
    <Clock size={14} data-testid="message-pending" />
  ) : (
    <>
      {isRead ? <CheckCheck size={14} /> : <Check size={14} />}
      {isGroup && message.read_by?.length > 0 && <span>{message.read_by.length}</span>}
    </>
  );
  const imported = importedLabel(message, translations);
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {imported && (
        <span data-testid="imported-mark" title={imported} className="inline-flex items-center">
          <History size={12} aria-hidden="true" /><span className="sr-only">{imported}</span>
        </span>
      )}
      {message.view_count != null && !message.is_deleted && <PostViews count={message.view_count} translations={translations} />}
      {message.edited_at && <span>{translations.edited}</span>}
      {message.encrypted && !message.is_deleted && <MessageUnconfirmedSender message={message} translations={translations} interactive={interactive} />}
      <span>{time}</span>
      {isMine && !message.delivery_error && (interactive && isGroup && !isUploading && !isPending && onOpenReadStatus ? (
        <button type="button" aria-label={translations.readBy} className="inline-flex items-center gap-0.5 transition-colors duration-150" onClick={(event) => {
          event.stopPropagation();
          onOpenReadStatus(message);
        }}>
          {status}
        </button>
      ) : (
        <span className="inline-flex items-center gap-0.5" title={statusLabel}>
          <span className="sr-only">{statusLabel}</span>{status}
        </span>
      ))}
    </span>
  );
};

export default MessageTime;
