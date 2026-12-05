import React, { useMemo } from 'react';
import { LockKeyhole } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { genericFileType, type FileTypeConfig } from '@/shared/contexts/fileTypesConfig';
import { saveDecryptedFile } from '@/shared/e2eeMedia/decryptedMedia';
import { DamagedFile } from '@/shared/e2eeMedia/encryptedFile';
import { mediaItems, shownAsFile, type DeclaredAttachment } from '@/shared/e2eeMedia/parseContent';
import { resolveMediaUrl } from '@/shared/lib/resolveMediaUrl';
import { encryptedAttachments, encryptedMedia } from '../model/encryptedMedia';
import type { Message } from '../model/types';
import FileMessage from './FileMessage';
import { LinkedMessageText } from './LinkedMessageText';

interface EncryptedFilesProps {
  message: Message;
  content: Record<string, unknown>;
  isMobile: boolean;
  getFileTypeConfig: (fileName: string) => FileTypeConfig | undefined;
  trailing?: React.ReactNode;
}

const urlOf = (attachments: (DeclaredAttachment & { url: string })[], id: string) => resolveMediaUrl(attachments.find((item) => item.id === id)?.url ?? '');

export const EncryptedFiles: React.FC<EncryptedFilesProps> = ({ message, content, isMobile, getFileTypeConfig, trailing }) => {
  const { translations } = useLanguage();
  const attachments = useMemo(() => encryptedAttachments(message), [message]);
  const parsed = useMemo(() => encryptedMedia(content, attachments), [content, attachments]);
  if (!parsed) {
    return (
      <span data-testid="encrypted-pending" className="inline-flex items-center gap-1.5 italic opacity-75">
        <LockKeyhole aria-hidden className="h-3.5 w-3.5 shrink-0" />{translations.encryptedFailed}{trailing}
      </span>
    );
  }
  const describe = (error: unknown) => (error instanceof DamagedFile ? translations.encryptedFileDamaged : translations.encryptedFileFailed);
  const caption = parsed.body.trim();
  return (
    <>
      {mediaItems(parsed).map((item) => {
        const declared = attachments.find((attachment) => attachment.id === item.file.url)?.kind;
        const shown = shownAsFile(item, declared);
        const name = shown.info['io.messenger.filename'] || translations.genericFile;
        const url = urlOf(attachments, item.file.url);
        return (
          <div key={item.file.url} data-testid="encrypted-file">
            <FileMessage config={getFileTypeConfig(name) ?? genericFileType(translations.genericFile)} fileName={name} fileUrl={url} isMobile={isMobile}
              fileSize={shown.info.size} describeFailure={describe} onDownload={(signal) => saveDecryptedFile(url, item.file, name, signal)} />
          </div>
        );
      })}
      {caption && (
        <div data-testid="message-caption" className="mt-2 whitespace-pre-wrap text-sm leading-snug">
          <LinkedMessageText text={caption} mentionsAll={message.mentions_all} />
        </div>
      )}
      {trailing}
    </>
  );
};
