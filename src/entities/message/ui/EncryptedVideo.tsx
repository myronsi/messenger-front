import React, { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import type { MediaContent } from '@/shared/e2eeMedia/content';
import { saveDecryptedFile } from '@/shared/e2eeMedia/decryptedMedia';
import { DamagedFile } from '@/shared/e2eeMedia/encryptedFile';
import { VideoPlayBadge } from '@/shared/ui/VideoPlayBadge';
import { formatAudioTime } from '../model/audioMessageHelpers';
import { seconds } from '../model/encryptedAudio';
import type { EncryptedAttachment } from '../model/encryptedMedia';
import { canPlayVideo, decryptVideo, playbackSource, useEncryptedPoster } from '../model/encryptedVideo';
import { fillPercent } from '../model/fillPercent';
import { DownloadButton } from './DownloadButton';
import { ProgressCircle } from './UploadProgress';

interface EncryptedVideoProps {
  item: MediaContent;
  url: string;
  attachments: EncryptedAttachment[];
}

type State =
  | { kind: 'idle' }
  | { kind: 'loading'; progress: number }
  | { kind: 'ready'; src: string }
  | { kind: 'unplayable' }
  | { kind: 'failed'; message: string };

const MIN_ASPECT = 9 / 16;
const MAX_ASPECT = 16 / 9;

export const EncryptedVideo: React.FC<EncryptedVideoProps> = ({ item, url, attachments }) => {
  const { translations } = useLanguage();
  const { w, h, duration } = item.info;
  const name = item.info['io.messenger.filename'] || translations.videoMessagePreview;
  const source = playbackSource(item, url, attachments);
  const [state, setState] = useState<State>(() => (canPlayVideo(source.mimetype) ? { kind: 'idle' } : { kind: 'unplayable' }));
  const poster = useEncryptedPoster(item, attachments);
  const controllerRef = useRef<AbortController | null>(null);
  const sourceRef = useRef<string | null>(null);

  const forgetSource = () => {
    if (sourceRef.current) URL.revokeObjectURL(sourceRef.current);
    sourceRef.current = null;
  };

  useEffect(() => () => {
    controllerRef.current?.abort();
    forgetSource();
  }, []);

  const play = async () => {
    if (state.kind === 'loading') {
      controllerRef.current?.abort();
      controllerRef.current = null;
      setState({ kind: 'idle' });
      return;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ kind: 'loading', progress: 0 });
    try {
      const blob = await decryptVideo(source.url, source.file, source.mimetype, source.size, (progress) => {
        if (controllerRef.current === controller) setState({ kind: 'loading', progress });
      }, controller.signal);
      if (controllerRef.current !== controller) return;
      forgetSource();
      sourceRef.current = URL.createObjectURL(blob);
      setState({ kind: 'ready', src: sourceRef.current });
    } catch (error) {
      if (controller.signal.aborted || controllerRef.current !== controller) return;
      setState({ kind: 'failed', message: error instanceof DamagedFile ? translations.encryptedFileDamaged : translations.encryptedFileFailed });
    }
  };

  const aspect = w && h ? Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, w / h)) : MAX_ASPECT;
  const length = seconds(duration);
  const status = state.kind === 'loading' ? fillPercent(translations.downloadProgress, Math.round(state.progress)) : '';

  return (
    <div data-testid="encrypted-video" className="relative w-[min(320px,70vw)] max-w-full overflow-hidden rounded-xl bg-black text-white" style={{ aspectRatio: String(aspect) }}>
      {state.kind === 'ready' ? (
        <video data-testid="encrypted-video-player" src={state.src} controls autoPlay playsInline className="absolute inset-0 h-full w-full bg-black object-contain"
          onError={() => { forgetSource(); setState({ kind: 'unplayable' }); }} />
      ) : (
        <>
          {poster && <img data-testid="encrypted-video-poster" src={poster} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none object-cover" />}
          {state.kind === 'unplayable' ? (
            <div data-testid="encrypted-video-unplayable" className="absolute inset-0 grid place-items-center bg-black/55 p-4 text-center text-xs font-medium">
              {translations.encryptedVideoUnplayable}
            </div>
          ) : state.kind === 'failed' ? (
            <button type="button" data-testid="encrypted-video-failed" onClick={() => void play()} className="absolute inset-0 grid place-items-center bg-black/55 p-4 text-center text-xs font-medium">
              {state.message}
            </button>
          ) : (
            <button type="button" data-testid="encrypted-video-play" aria-label={state.kind === 'loading' ? translations.cancelDownload : translations.playVideo}
              onClick={() => void play()} className="absolute inset-0 grid place-items-center">
              {state.kind === 'loading'
                ? <ProgressCircle progress={state.progress} label={status}><X size={14} /></ProgressCircle>
                : <VideoPlayBadge size="md" />}
            </button>
          )}
          {length && (
            <span className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium tabular-nums">{formatAudioTime(length)}</span>
          )}
          <div className="absolute right-1.5 top-1.5 rounded-full bg-black/45">
            <DownloadButton fileUrl={url} fileName={name} icon={<Download size={16} />}
              onDownload={(signal) => saveDecryptedFile(url, item.file, name, signal)} />
          </div>
        </>
      )}
    </div>
  );
};
