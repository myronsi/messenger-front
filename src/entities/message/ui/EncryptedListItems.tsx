import React from 'react';
import { FileText, Image as ImageIcon, LockKeyhole } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { genericFileType, type FileTypeConfig } from '@/shared/contexts/fileTypesConfig';
import { saveDecryptedFile } from '@/shared/e2eeMedia/decryptedMedia';
import { DamagedFile } from '@/shared/e2eeMedia/encryptedFile';
import type { EnvelopeText } from '@/shared/lib/encryptedText';
import { VideoPlayBadge } from '@/shared/ui/VideoPlayBadge';
import { formatAudioTime } from '../model/audioMessageHelpers';
import { seconds } from '../model/encryptedAudio';
import { useEncryptedListItem } from '../model/encryptedListItem';
import type { EncryptedAttachment } from '../model/encryptedMedia';
import { encryptedNotice } from '../model/encryptedMessage';
import { useEncryptedPoster } from '../model/encryptedVideo';
import type { ProfileAudioItem } from '../model/profileMedia';
import type { EncryptedSource } from '../model/types';
import FileMessage from './FileMessage';
import ProfileAudioRow from './ProfileAudioRow';

const NO_ATTACHMENTS: EncryptedAttachment[] = [];

const useNotice = (state: EnvelopeText | null) => {
  const { translations } = useLanguage();
  return state?.kind === 'text' ? translations.encryptedFailed : encryptedNotice(state ?? { kind: 'reading' }, translations);
};

export const EncryptedMediaTile: React.FC<{ source: EncryptedSource; onOpen?: () => void }> = ({ source, onOpen }) => {
  const { translations } = useLanguage();
  const { state, shown } = useEncryptedListItem(source);
  const first = shown[0];
  const poster = useEncryptedPoster(first?.item, first?.attachments ?? NO_ATTACHMENTS);
  const notice = useNotice(state);
  if (!first) {
    return (
      <button type="button" data-testid="encrypted-media-placeholder" title={notice} aria-label={notice} onClick={onOpen}
        className="grid aspect-square place-items-center rounded-md bg-muted text-muted-foreground">
        <LockKeyhole aria-hidden className="h-5 w-5" />
      </button>
    );
  }
  const { item } = first;
  const video = item.msgtype === 'm.video';
  const length = video ? seconds(item.info.duration) : undefined;
  const name = item.info['io.messenger.filename'] || (video ? translations.videoMessagePreview : translations.photoMessage);
  return (
    <button type="button" data-testid="encrypted-media-tile" data-kind={item.msgtype} title={name} aria-label={name} onClick={onOpen}
      className="relative aspect-square overflow-hidden rounded-md bg-muted text-muted-foreground">
      {poster
        ? <img src={poster} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none object-cover" />
        : <span className="absolute inset-0 grid place-items-center">{item.msgtype === 'm.file' ? <FileText aria-hidden className="h-5 w-5" /> : <ImageIcon aria-hidden className="h-5 w-5" />}</span>}
      {video && <span className="absolute inset-0 grid place-items-center"><VideoPlayBadge size="sm" /></span>}
      {length && (
        <span className="pointer-events-none absolute bottom-1 left-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white">{formatAudioTime(length)}</span>
      )}
    </button>
  );
};

const PlaceholderRow: React.FC<{ notice: string; onShowInChat?: () => void }> = ({ notice, onShowInChat }) => {
  const { translations } = useLanguage();
  return (
    <div data-testid="encrypted-list-placeholder" className="flex items-center gap-2 rounded-bubble bg-accent px-3 py-2 text-sm text-accent-foreground">
      <LockKeyhole aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-75" />
      <span className="min-w-0 flex-1 truncate italic opacity-75">{notice}</span>
      {onShowInChat && (
        <button type="button" onClick={onShowInChat} className="shrink-0 text-xs font-medium text-primary hover:underline">{translations.showInChat}</button>
      )}
    </div>
  );
};

interface FileItemsProps {
  source: EncryptedSource;
  isMobile: boolean;
  getFileTypeConfig: (fileName: string) => FileTypeConfig | undefined;
}

export const EncryptedFileItems: React.FC<FileItemsProps> = ({ source, isMobile, getFileTypeConfig }) => {
  const { translations } = useLanguage();
  const { state, shown, caption } = useEncryptedListItem(source);
  const notice = useNotice(state);
  if (!shown.length) {
    return (
      <span data-testid="encrypted-list-placeholder" className="inline-flex items-center gap-1.5 text-sm italic opacity-75">
        <LockKeyhole aria-hidden className="h-3.5 w-3.5 shrink-0" />{notice}
      </span>
    );
  }
  const describe = (error: unknown) => (error instanceof DamagedFile ? translations.encryptedFileDamaged : translations.encryptedFileFailed);
  return (
    <>
      {shown.map(({ item, url }) => {
        const name = item.info['io.messenger.filename'] || translations.genericFile;
        return (
          <div key={item.file.url} data-testid="encrypted-file">
            <FileMessage config={getFileTypeConfig(name) ?? genericFileType(translations.genericFile)} fileName={name} fileUrl={url} isMobile={isMobile}
              fileSize={item.info.size} describeFailure={describe} onDownload={(signal) => saveDecryptedFile(url, item.file, name, signal)} />
          </div>
        );
      })}
      {caption && <div className="mt-1 line-clamp-2 text-sm">{caption}</div>}
    </>
  );
};

interface AudioRowProps {
  audio: ProfileAudioItem;
  source: EncryptedSource;
  isMine: boolean;
  onPlay: (startAt?: number) => void;
  onShowInChat?: () => void;
  isMobile: boolean;
  getFileTypeConfig: (fileName: string) => FileTypeConfig | undefined;
}

export const EncryptedAudioRow: React.FC<AudioRowProps> = ({ audio, source, isMine, onPlay, onShowInChat, isMobile, getFileTypeConfig }) => {
  const { translations } = useLanguage();
  const { state, shown } = useEncryptedListItem(source);
  const notice = useNotice(state);
  const first = shown[0];
  if (!first) return <PlaceholderRow notice={notice} onShowInChat={onShowInChat} />;
  if (first.item.msgtype !== 'm.audio') {
    return (
      <div className="rounded-bubble bg-accent px-3 py-2 text-accent-foreground">
        <EncryptedFileItems source={source} isMobile={isMobile} getFileTypeConfig={getFileTypeConfig} />
      </div>
    );
  }
  const decrypted: ProfileAudioItem = {
    ...audio,
    url: first.url,
    name: first.item.info['io.messenger.filename'] || translations.audioMessagePreview,
    kind: first.voice ? 'voice' : 'file',
    duration: seconds(first.item.info.duration),
    waveform: first.item.info['io.messenger.waveform'],
  };
  return <ProfileAudioRow audio={decrypted} isMine={isMine} onPlay={onPlay} onShowInChat={onShowInChat} encrypted />;
};
