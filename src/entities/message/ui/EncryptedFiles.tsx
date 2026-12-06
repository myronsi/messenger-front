import React, { useMemo } from 'react';
import type { EntityId } from '@/shared/api/entityId';
import { LockKeyhole } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { genericFileType, type FileTypeConfig } from '@/shared/contexts/fileTypesConfig';
import type { MediaContent } from '@/shared/e2eeMedia/content';
import { saveDecryptedFile } from '@/shared/e2eeMedia/decryptedMedia';
import { DamagedFile } from '@/shared/e2eeMedia/encryptedFile';
import { resolveMediaUrl } from '@/shared/lib/resolveMediaUrl';
import { useImageDrawing } from '@/shared/ui/drawing';
import type { ViewerImageInfo } from '@/shared/ui/image-viewer';
import { drawActionFor } from '../model/drawAction';
import { encryptedVisual, shownItems, visualAttachment, type EncryptedAttachment } from '../model/encryptedMedia';
import type { Message } from '../model/types';
import AlbumMessage from './AlbumMessage';
import FileMessage from './FileMessage';
import { EncryptedAudio } from './EncryptedAudio';
import { EncryptedVideo } from './EncryptedVideo';
import ImageMessage from './ImageMessage';
import { LinkedMessageText } from './LinkedMessageText';

interface EncryptedFilesProps {
  message: Message;
  content: Record<string, unknown>;
  isMobile: boolean;
  getFileTypeConfig: (fileName: string) => FileTypeConfig | undefined;
  trailing?: React.ReactNode;
  isMine?: boolean;
  onPlayAudio?: (id: EntityId, startAt?: number) => void;
  viewerInfo?: ViewerImageInfo;
}

const resolverOf = (attachments: EncryptedAttachment[]) => (id: string) => resolveMediaUrl(attachments.find((item) => item.id === id)?.url ?? '');

const isVisual = (item: MediaContent) => item.msgtype === 'm.image';

export const EncryptedFiles: React.FC<EncryptedFilesProps> = ({
  message, content, isMobile, getFileTypeConfig, trailing, isMine = false, onPlayAudio, viewerInfo,
}) => {
  const { translations } = useLanguage();
  const drawingContext = useImageDrawing();
  const read = useMemo(() => {
    const found = shownItems(message, content);
    if (!found) return null;
    const resolve = resolverOf(found.attachments);
    const visuals = found.shown.map((item) => (isVisual(item) ? encryptedVisual(item, resolve) : null));
    const album = visuals.length > 1 ? visuals.flatMap((image) => (image ? [visualAttachment(image)] : [])) : [];
    return { ...found, resolve, visuals, album: album.length > 1 && album.length === visuals.length ? album : null };
  }, [message, content]);
  if (!read) {
    return (
      <span data-testid="encrypted-pending" className="inline-flex items-center gap-1.5 italic opacity-75">
        <LockKeyhole aria-hidden className="h-3.5 w-3.5 shrink-0" />{translations.encryptedFailed}{trailing}
      </span>
    );
  }
  const { parsed, attachments, shown, resolve, visuals, album } = read;
  const describe = (error: unknown) => (error instanceof DamagedFile ? translations.encryptedFileDamaged : translations.encryptedFileFailed);
  const caption = parsed.body.trim();
  const visual = visuals.every(Boolean);
  const info = viewerInfo ?? { sender: message.sender, avatarName: message.sender, avatarUrl: message.avatar_url, sentAt: message.timestamp };
  const renderItem = (item: MediaContent, index: number) => {
    const url = resolve(item.file.url);
    const image = visuals[index];
    switch (item.msgtype) {
      case 'm.image':
        return image && (
          <div key={item.file.url} data-testid="encrypted-image">
            <ImageMessage messageId={message.id} fileUrl={image.source} thumbnailUrl={image.thumbnail} displayUrl={image.display}
              placeholder={image.placeholder} width={image.width} height={image.height} fileName={image.name} isMine={isMine} viewerInfo={info}
              drawing={image.drawing} onDraw={drawActionFor(drawingContext, message.id, visualAttachment(image), image.source)} />
          </div>
        );
      case 'm.audio':
        return (
          <div key={item.file.url} data-testid="encrypted-audio">
            <EncryptedAudio messageId={message.id} item={item} url={url} isMine={isMine}
              onPlay={(startAt) => onPlayAudio?.(message.id, startAt)} />
          </div>
        );
      case 'm.video':
        return <EncryptedVideo key={item.file.url} item={item} url={url} attachments={attachments} />;
      default: {
        const name = item.info['io.messenger.filename'] || translations.genericFile;
        return (
          <div key={item.file.url} data-testid="encrypted-file">
            <FileMessage config={getFileTypeConfig(name) ?? genericFileType(translations.genericFile)} fileName={name} fileUrl={url} isMobile={isMobile}
              fileSize={item.info.size} describeFailure={describe} onDownload={(signal) => saveDecryptedFile(url, item.file, name, signal)} />
          </div>
        );
      }
    }
  };
  return (
    <>
      {album ? <AlbumMessage messageId={message.id} items={album} viewerInfo={info} encrypted /> : shown.map(renderItem)}
      {caption && (
        <div data-testid="message-caption" className={`whitespace-pre-wrap text-sm leading-snug ${visual ? 'w-0 min-w-full px-3 pb-2 pt-1' : 'mt-2'}`}>
          <LinkedMessageText text={caption} mentionsAll={message.mentions_all} />
        </div>
      )}
      {trailing}
    </>
  );
};
