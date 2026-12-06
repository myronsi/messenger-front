import { AuthenticatedImage } from '@/shared/ui/AuthenticatedImage';
import React, { useState, useRef, useCallback, useLayoutEffect } from 'react';
import { MessageSquare } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { getImageDimensions, rememberImageDimensions } from '../../../shared/lib/imageDimensions';
import { ImageViewer, type ViewerImage, type ViewerImageInfo } from '@/shared/ui/image-viewer';
import type { EntityId } from '@/shared/api/entityId';
import { useGalleryOpener, type OpenGallery } from '../model/chatGallery';
import { useMediaPreload } from '@/shared/api/useMediaPreload';
import { VideoPlayBadge } from '@/shared/ui/VideoPlayBadge';
import { MediaVisual } from './MediaVisual';
import { DrawingOverlay, type Drawing } from '@/shared/ui/drawing';
import { UploadProgressRing } from './UploadProgress';
import { AnimationVideo } from './AnimationVideo';
import { placeholderDataURL } from '@/shared/lib/thumbhash';
import { useLowDataMode } from '@/shared/lib/lowDataMode';
import type { MediaProcessing } from '../model/types';

const MAX_HEIGHT = 300;
const MAX_WIDTH = 300;
const PLACEHOLDER = { width: 240, height: 180 };
const VIDEO_PLACEHOLDER = { width: 16, height: 10 };

interface ImageMessageProps {
  messageId?: EntityId;
  fileUrl: string;
  thumbnailUrl?: string;
  displayUrl?: string;
  animationUrl?: string;
  placeholder?: string;
  processing?: MediaProcessing;
  width?: number;
  height?: number;
  fileName: string;
  isMine: boolean;
  isVideo?: boolean;
  onBroken?: () => void;
  onReply?: () => void;
  viewerInfo?: ViewerImageInfo;
  drawing?: Drawing | null;
  onDraw?: (onSent?: () => void) => void;
  onMakeSticker?: () => void;
  uploadProgress?: number;
}

const ImageMessage: React.FC<ImageMessageProps> = ({
  messageId, fileUrl, thumbnailUrl, displayUrl, animationUrl, placeholder, processing, width, height, fileName, isVideo = false, onBroken, onReply,
  viewerInfo, drawing, onDraw, onMakeSticker, uploadProgress,
}) => {
  const { translations } = useLanguage();
  const [viewer, setViewer] = useState<OpenGallery | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const knownSize = width && height && width > 0 && height > 0 ? { width, height } : undefined;
  const [dimensions, setDimensions] = useState(() => knownSize ?? (isVideo ? undefined : getImageDimensions(fileUrl)));
  const [isLoaded, setIsLoaded] = useState(false);
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const lowData = useLowDataMode() && !fileUrl.startsWith('blob:');
  const previewUrl = thumbnailUrl && !thumbnailFailed ? thumbnailUrl : lowData ? displayUrl : fileUrl;
  const [shownAtOnce, setShownAtOnce] = useState(false);
  const [fadedIn, setFadedIn] = useState(false);
  useLayoutEffect(() => {
    if (isLoaded || isVideo || !imageRef.current?.naturalWidth) return;
    setShownAtOnce(true);
    setIsLoaded(true);
  }, [isLoaded, isVideo, previewUrl]);
  const preloadHandlers = useMediaPreload(isVideo ? undefined : displayUrl ?? fileUrl);

  const closeViewer = useCallback(() => setViewer(null), []);
  const openGallery = useGalleryOpener(messageId, closeViewer);
  const markLoaded = useCallback(() => setIsLoaded(true), []);

  const shape = knownSize ?? dimensions;
  const box = shape ?? (isVideo ? VIDEO_PLACEHOLDER : PLACEHOLDER);
  const aspect = shape ? shape.width / shape.height : undefined;
  const open = (event: React.MouseEvent) => {
    event.stopPropagation();
    const local: ViewerImage[] = [{
      url: !isVideo && displayUrl ? displayUrl : fileUrl, fullUrl: !isVideo && displayUrl ? fileUrl : undefined, downloadName: fileName,
      name: fileName, isVideo, previewUrl: thumbnailFailed ? undefined : thumbnailUrl, info: viewerInfo,
      drawing, aspect, onDraw: onDraw && (() => onDraw(closeViewer)), onMakeSticker,
    }];
    setViewer(openGallery(local, [fileUrl], 0));
  };
  const visualClass = `block h-full w-full select-none rounded-2xl object-cover ${shownAtOnce ? '' : 'transition-opacity duration-150'} ${isLoaded ? 'opacity-100' : 'opacity-0'}`;
  const blur = isLoaded && (shownAtOnce || fadedIn) ? undefined : placeholderDataURL(placeholder);
  const optimizing = isVideo && (processing === 'queued' || processing === 'running');
  const preparing = !isVideo && !thumbnailUrl && (processing === 'queued' || processing === 'running');
  const held = !isVideo && !preparing && !previewUrl;

  return (
    <>
      <div
        className={`relative group max-w-full overflow-hidden rounded-2xl ${isVideo || preparing || held ? 'bg-muted' : ''}`}
        style={{
          width: `${Math.min(MAX_WIDTH, MAX_HEIGHT * (box.width / box.height))}px`,
          aspectRatio: `${box.width} / ${box.height}`,
          ...(blur ? { backgroundImage: `url(${blur})`, backgroundSize: 'cover' } : {}),
        }}
      >
        {isVideo ? (
          <button type="button" onClick={open} title={fileName} aria-label={`${translations.playVideo} ${fileName}`}
            className="block h-full w-full cursor-pointer focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
            <MediaVisual url={fileUrl} poster={thumbnailUrl} isVideo className={visualClass} onReady={markLoaded}
              onVideoSize={(videoWidth, videoHeight) => {
                if (!knownSize && videoWidth && videoHeight) setDimensions({ width: videoWidth, height: videoHeight });
              }} />
            <VideoPlayBadge className="absolute inset-0 m-auto transition-transform duration-200 group-hover:scale-110" />
          </button>
        ) : preparing || held ? (
          <button type="button" onClick={open} title={fileName} aria-label={fileName} aria-busy={preparing || undefined}
            data-testid={preparing ? 'image-preparing' : 'image-held'}
            className={`block h-full w-full ${preparing ? 'animate-pulse' : ''} cursor-pointer focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring`} />
        ) : (
          <AuthenticatedImage
            ref={imageRef}
            src={previewUrl ?? fileUrl}
            alt={fileName}
            loading="lazy"
            decoding="async"
            width={box.width}
            height={box.height}
            onTransitionEnd={(event) => { if (event.propertyName === 'opacity') setFadedIn(true); }}
            onLoad={(e) => {
              setIsLoaded(true);
              const { naturalWidth, naturalHeight } = e.currentTarget;
              if (knownSize || !naturalWidth || !naturalHeight) return;
              if (previewUrl === fileUrl) rememberImageDimensions(fileUrl, naturalWidth, naturalHeight);
              else if (dimensions && Math.abs(dimensions.width / dimensions.height - naturalWidth / naturalHeight) < 0.01) return;
              if (!dimensions || dimensions.width !== naturalWidth || dimensions.height !== naturalHeight) {
                setDimensions({ width: naturalWidth, height: naturalHeight });
              }
            }}
            onError={() => {
              if (previewUrl !== fileUrl && !thumbnailFailed) setThumbnailFailed(true);
              else {
                setIsLoaded(true);
                onBroken?.();
              }
            }}
            {...preloadHandlers}
            onClick={open}
            className={`${visualClass} cursor-pointer`}
            style={{
              userSelect: 'none',
              WebkitUserSelect: 'none'
            }}
            draggable={false}
          />
        )}
        {!isVideo && animationUrl && isLoaded && !lowData && <AnimationVideo url={animationUrl} label={fileName} onClick={open} className="rounded-2xl" />}
        {optimizing && (
          <span data-testid="media-optimizing" className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
            {translations.mediaOptimizing}
          </span>
        )}
        {!isVideo && isLoaded && <DrawingOverlay drawing={drawing} aspect={aspect} />}
        {uploadProgress !== undefined && <UploadProgressRing progress={uploadProgress} />}
        {onReply && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl bg-black/30 opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:hidden">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onReply();
              }}
              aria-label={translations.replyToMessage || 'Reply'}
              className="pointer-events-auto p-2 bg-black/50 hover:bg-black/70 rounded-full text-white transition-colors backdrop-blur-xs"
            >
              <MessageSquare className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {viewer && <ImageViewer images={viewer.images} initialIndex={viewer.index} onClose={closeViewer} />}
    </>
  );
};

export default ImageMessage;
