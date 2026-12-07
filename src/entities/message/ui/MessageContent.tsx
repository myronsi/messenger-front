import { cancelUpload } from '@/shared/lib/uploadCancellation';
import { Download } from 'lucide-react';
import { DownloadButton } from './DownloadButton';
import type { EntityId } from '@/shared/api/entityId';
import type { Translations } from '@/shared/contexts/LanguageContext';
import React from 'react';
import type { Message, MessageSticker } from '../model/types';
import { resolveMediaUrl } from '@/shared/lib/resolveMediaUrl';
import { FileTypeConfig, genericFileType } from '@/shared/contexts/fileTypesConfig';
import AudioMessage from './AudioMessage';
import ImageMessage from './ImageMessage';
import AlbumMessage from './AlbumMessage';
import { attachmentView, isVoiceAttachment } from '../model/videoAttachment';
import { mayBeAnimatedWebP } from '../model/animatedWebP';
import { makeStickerAction } from '../model/stickerSource';
import { UploadProgressRing } from './UploadProgress';
import FileMessage from './FileMessage';
import { LinkedMessageText } from './LinkedMessageText';
import { MessageTextBody } from './MessageTextBody';
import LinkPreviewCard from './LinkPreviewCard';
import { AppLinkCard } from './AppLinkCard';
import { appLinkFrom } from '../model/appLink';
import { messageLinks } from '@/shared/lib/messageLinks';
import { useImageDrawing } from '@/shared/ui/drawing';
import { useLowDataMode } from '@/shared/lib/lowDataMode';
import { drawActionFor } from '../model/drawAction';
import { StickerMessage } from './StickerMessage';
import { PollMessage } from './PollMessage';
import { SealedPollMessage } from './SealedPollMessage';
import { ContactMessage } from './ContactMessage';
import { LocationMessage } from './LocationMessage';
import { EncryptedMessageText } from './EncryptedMessageText';
import { useLinkPreviewsEnabled } from '@/shared/lib/linkPreviewSetting';

interface MessageContentProps {
  message: Message;
  sticker?: MessageSticker;
  isMobile: boolean;
  translations: Translations;
  getFileTypeConfig: (fileName: string) => FileTypeConfig | undefined;
  isOwnMessage: (message: Message) => boolean;
  renderMessageContent: (message: Message) => React.ReactNode;
  onPlayAudio: (id: EntityId, startAt?: number) => void;
  trailing?: React.ReactNode;
  mediaBroken?: boolean;
  onMediaBroken?: () => void;
}

const MessageContent: React.FC<MessageContentProps> = ({
  message,
  sticker,
  isMobile,
  translations,
  getFileTypeConfig,
  isOwnMessage,
  renderMessageContent,
  onPlayAudio,
  trailing,
  mediaBroken = false,
  onMediaBroken,
}) => {
  const imageDrawing = useImageDrawing();
  const linkPreviews = useLinkPreviewsEnabled();
  const lowData = useLowDataMode();
  const shownSticker = sticker ?? (message.encrypted ? undefined : message.sticker);
  if (shownSticker && !message.is_deleted && !mediaBroken) return <StickerMessage sticker={shownSticker} onBroken={onMediaBroken} />;
  if (!message.is_deleted && message.sealed_poll && message.encrypted) {
    return <SealedPollMessage message={message} sealed={message.sealed_poll} isMine={isOwnMessage(message)} />;
  }
  if (!message.is_deleted && message.poll) return <PollMessage message={message} poll={message.poll} isMine={isOwnMessage(message)} />;
  if (!message.is_deleted && message.contact) return <ContactMessage contact={message.contact} isMine={isOwnMessage(message)} />;
  if (!message.is_deleted && message.location) return <LocationMessage location={message.location} isMine={isOwnMessage(message)} />;
  const viewerInfo = {
    sender: isOwnMessage(message) ? translations.replyFromYou : message.sender,
    avatarName: message.sender, avatarUrl: message.avatar_url, sentAt: message.timestamp,
  };
  if (message.encrypted && !message.is_deleted) {
    return (
      <EncryptedMessageText message={message} trailing={trailing} isMobile={isMobile} getFileTypeConfig={getFileTypeConfig}
        isMine={isOwnMessage(message)} onPlayAudio={onPlayAudio} viewerInfo={viewerInfo} />
    );
  }
  if (message.type !== 'file' || typeof message.content === 'string') {
    const content = renderMessageContent(message);
    if (typeof content !== 'string') return <>{content}{trailing}</>;
    const parts = message.is_deleted || message.system_event ? [] : messageLinks(content);
    const links = parts.filter((part) => part.href);
    const link = links[0]?.href;
    const appLink = link ? appLinkFrom(link) : null;
    const isMine = isOwnMessage(message);
    const text = <MessageTextBody text={content} trailing={trailing} mentionsAll={message.mentions_all} />;
    if (appLink && links.length === 1 && parts.every((part) => part.href || !part.text.trim())) {
      return <AppLinkCard link={appLink} isMine={isMine} standalone fallback={text} />;
    }
    return (
      <>
        {text}
        {appLink ? <AppLinkCard link={appLink} isMine={isMine} /> : link && linkPreviews && <LinkPreviewCard url={link} isMine={isMine} />}
      </>
    );
  }

  const fileName = message.content.file_name || '';
  const fileUrl = message.content.file_url || '';
  const fullFileUrl = resolveMediaUrl(fileUrl);
  const config = getFileTypeConfig(fileName);
  const audioMetadata = message.content.audio_metadata;
  const caption = message.content.caption?.trim();
  const withCaption = (content: React.ReactNode, isImage = false) => (
    <>
      {content}
      {caption && (
        <div data-testid="message-caption" className={`whitespace-pre-wrap text-sm leading-snug ${isImage ? 'w-0 min-w-full px-3 pb-2 pt-1' : 'mt-2'}`}>
          <LinkedMessageText text={caption} mentionsAll={message.mentions_all} />
        </div>
      )}
    </>
  );
  const uploadProgress = message.upload_status === 'uploading' ? message.upload_progress ?? 0 : undefined;
  if (message.content.album?.length) {
    return withCaption(
      <div className="relative w-fit max-w-full">
        <AlbumMessage messageId={message.id} items={message.content.album} viewerInfo={viewerInfo} />
        {uploadProgress !== undefined && <UploadProgressRing progress={uploadProgress} />}
      </div>,
      true,
    );
  }

  const isPictureName = !!config?.isSpecial && config.replyText === translations.image;
  const view = attachmentView(message.content, isPictureName);
  if (view === 'audio') {
    return withCaption(
      <>
        {!isVoiceAttachment(message.content) && fileName && (
          <div className="mb-0.5 flex max-w-[260px] items-center gap-1">
            <div data-testid="audio-file-name" className="min-w-0 flex-1 truncate text-xs font-medium opacity-90" title={fileName}>{fileName}</div>
            {uploadProgress === undefined && <DownloadButton fileUrl={fullFileUrl} fileName={fileName} icon={<Download size={16} />} />}
          </div>
        )}
        <AudioMessage
          fileUrl={fullFileUrl}
          messageId={message.id}
          duration={audioMetadata?.duration}
          waveform={audioMetadata?.waveform}
          isMine={isOwnMessage(message)}
          variant={isVoiceAttachment(message.content) ? 'voice' : 'music'}
          onPlay={(startAt) => onPlayAudio(message.id, startAt)}
        />
      </>,
    );
  }

  const isVideo = !!fileUrl && view === 'video';
  const isPicture = view === 'image';
  const fileMessage = (
    <FileMessage config={config ?? genericFileType(translations.genericFile)} fileName={fileName} fileUrl={fullFileUrl} isMobile={isMobile}
      fileSize={message.content.file_size} uploadProgress={uploadProgress} onCancelUpload={() => cancelUpload(message.id)} />
  );
  if ((mediaBroken && isPicture) || !(isVideo || isPicture)) return withCaption(fileMessage);
  return withCaption(
    <ImageMessage
      messageId={message.id}
      fileUrl={fullFileUrl}
      thumbnailUrl={message.content.thumbnail_url && (lowData || !mayBeAnimatedWebP(message.content))
        ? resolveMediaUrl(message.content.thumbnail_url) : undefined}
      displayUrl={message.content.display_url ? resolveMediaUrl(message.content.display_url) : undefined}
      animationUrl={message.content.animation_url}
      placeholder={message.content.placeholder}
      processing={message.content.processing}
      width={message.content.image_width}
      height={message.content.image_height}
      fileName={fileName}
      isMine={isOwnMessage(message)}
      isVideo={isVideo}
      onBroken={onMediaBroken}
      viewerInfo={viewerInfo}
      drawing={message.content.drawing}
      onDraw={isVideo ? undefined : drawActionFor(imageDrawing, message.id, message.content, fullFileUrl)}
      onMakeSticker={uploadProgress === undefined ? makeStickerAction(message.content) : undefined}
      uploadProgress={uploadProgress}
    />,
    true
  );
};

export default MessageContent;
