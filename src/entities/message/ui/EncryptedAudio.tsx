import React from 'react';
import { Download } from 'lucide-react';
import type { EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import type { MediaContent } from '@/shared/e2eeMedia/content';
import { saveDecryptedFile } from '@/shared/e2eeMedia/decryptedMedia';
import { seconds } from '../model/encryptedAudio';
import AudioMessage from './AudioMessage';
import { DownloadButton } from './DownloadButton';

interface EncryptedAudioProps {
  messageId: EntityId;
  item: MediaContent;
  url: string;
  isMine: boolean;
  onPlay: (startAt?: number) => void;
}

export const EncryptedAudio: React.FC<EncryptedAudioProps> = ({ messageId, item, url, isMine, onPlay }) => {
  const { translations } = useLanguage();
  const voice = item['io.messenger.voice'] === true;
  const name = item.info['io.messenger.filename'] || translations.audioMessagePreview;
  return (
    <>
      {!voice && (
        <div className="mb-0.5 flex max-w-[260px] items-center gap-1">
          <div data-testid="audio-file-name" className="min-w-0 flex-1 truncate text-xs font-medium opacity-90" title={name}>{name}</div>
          <DownloadButton fileUrl={url} fileName={name} icon={<Download size={16} />}
            onDownload={(signal) => saveDecryptedFile(url, item.file, name, signal)} />
        </div>
      )}
      <AudioMessage fileUrl={url} messageId={messageId} duration={seconds(item.info.duration)} waveform={item.info['io.messenger.waveform']}
        isMine={isMine} variant={voice ? 'voice' : 'music'} encrypted onPlay={onPlay} />
    </>
  );
};
