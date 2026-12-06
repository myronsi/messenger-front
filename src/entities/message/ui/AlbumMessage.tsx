import { useCallback, useMemo, useState } from 'react';
import { resolveMediaUrl } from '@/shared/lib/resolveMediaUrl';
import { ImageViewer, type ViewerImage, type ViewerImageInfo } from '@/shared/ui/image-viewer';
import type { MessageAttachment } from '../model/types';
import { isVideoAttachment } from '../model/videoAttachment';
import { attachmentAspect, drawActionFor } from '../model/drawAction';
import { mayBeAnimatedWebP } from '../model/animatedWebP';
import { makeStickerAction } from '../model/stickerSource';
import { useImageDrawing } from '@/shared/ui/drawing';
import { useLowDataMode } from '@/shared/lib/lowDataMode';
import type { EntityId } from '@/shared/api/entityId';
import MediaTile from './MediaTile';
import { useGalleryOpener, type OpenGallery } from '../model/chatGallery';

const ROW_SIZES: Record<number, number[]> = {
  2: [2], 3: [1, 2], 4: [1, 3], 5: [2, 3], 6: [3, 3], 7: [1, 3, 3], 8: [2, 3, 3], 9: [3, 3, 3], 10: [1, 3, 3, 3],
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const ratioOf = (item: MessageAttachment) => (
  item.image_width && item.image_height ? clamp(item.image_width / item.image_height, 0.6, 1.9) : 1
);

function albumRows<T>(items: T[]): T[][] {
  const sizes = ROW_SIZES[items.length] ?? Array.from({ length: Math.ceil(items.length / 3) }, () => 3);
  let start = 0;
  return sizes.map((size) => items.slice(start, (start += size))).filter((row) => row.length);
}

const rowAspect = (ratios: number[]) => {
  const total = ratios.reduce((sum, ratio) => sum + ratio, 0);
  return ratios.length === 1 ? clamp(total, 1.25, 2) : clamp(total, Math.max(1.2, ratios.length * 0.8), ratios.length * 1.8);
};

interface AlbumMessageProps {
  messageId: EntityId;
  items: MessageAttachment[];
  viewerInfo: ViewerImageInfo;
  encrypted?: boolean;
}

export default function AlbumMessage({ messageId, items, viewerInfo, encrypted = false }: AlbumMessageProps) {
  const [viewer, setViewer] = useState<OpenGallery | null>(null);
  const closeViewer = useCallback(() => setViewer(null), []);
  const openGallery = useGalleryOpener(messageId, closeViewer);
  const drawing = useImageDrawing();
  const lowData = useLowDataMode();
  const media = useMemo(() => items.map((item, index) => {
    const isVideo = isVideoAttachment(item);
    const url = resolveMediaUrl(item.file_url);
    const draw = isVideo ? undefined : drawActionFor(drawing, messageId, item, url);
    return {
      index, ratio: ratioOf(item), isVideo, url, name: item.file_name, drawing: item.drawing, aspect: attachmentAspect(item),
      poster: item.thumbnail_url && (encrypted || lowData || !mayBeAnimatedWebP(item)) ? resolveMediaUrl(item.thumbnail_url) : undefined,
      display: !isVideo && item.display_url ? resolveMediaUrl(item.display_url) : undefined,
      placeholder: item.placeholder,
      onDraw: draw && (() => draw(closeViewer)), onMakeSticker: encrypted ? undefined : makeStickerAction(item),
    };
  }), [closeViewer, drawing, encrypted, items, lowData, messageId]);
  const viewerItems = useMemo<ViewerImage[]>(() => media.map((item) => ({
    url: item.display ?? item.url, fullUrl: item.display ? item.url : undefined, name: item.name, downloadName: item.name,
    previewUrl: item.poster, isVideo: item.isVideo, info: viewerInfo,
    drawing: item.drawing, aspect: item.aspect, onDraw: item.onDraw, onMakeSticker: item.onMakeSticker,
  })), [media, viewerInfo]);
  const open = (index: number) => setViewer(openGallery(viewerItems, media.map((item) => item.url), index));

  return (
    <div data-testid="message-album" className="flex w-[20rem] max-w-full flex-col gap-0.5 overflow-hidden rounded-2xl">
      {albumRows(media).map((row) => (
        <div key={row[0].index} className="flex gap-0.5" style={{ aspectRatio: rowAspect(row.map((item) => item.ratio)) }}>
          {row.map((item) => (
            <MediaTile key={`${item.url}-${item.index}`} url={item.url} poster={item.poster} name={item.name} isVideo={item.isVideo} placeholder={item.placeholder} viewUrl={item.display}
              badge={row.length > 2 ? 'sm' : 'md'} className="h-full" style={{ flex: `${item.ratio} 1 0%` }} drawing={item.drawing} aspect={item.aspect}
              onOpen={() => open(item.index)} />
          ))}
        </div>
      ))}
      {viewer && <ImageViewer images={viewer.images} initialIndex={viewer.index} onClose={closeViewer} />}
    </div>
  );
}
