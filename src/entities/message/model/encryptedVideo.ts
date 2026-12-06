import { useEffect, useState } from 'react';
import { fetchMedia } from '@/shared/api/fetchMedia';
import type { MediaContent } from '@/shared/e2eeMedia/content';
import { acquireDecryptedMedia } from '@/shared/e2eeMedia/decryptedMedia';
import type { EncryptedFileInfo } from '@/shared/e2eeMedia/encryptedFile';
import { decryptMedia } from '@/shared/e2eeMedia/mediaCrypto';
import { placeholderDataURL } from '@/shared/lib/thumbhash';
import { partUrl } from './encryptedAudio';
import type { EncryptedAttachment } from './encryptedMedia';

const TRIED_ANYWAY = new Set(['video/quicktime']);

export const canPlayVideo = (mimetype: string, probe: Pick<HTMLVideoElement, 'canPlayType'> = document.createElement('video')) => (
  TRIED_ANYWAY.has(mimetype) || probe.canPlayType(mimetype) !== ''
);

export const downloadCiphertext = async (url: string, expected: number, onProgress: (percent: number) => void, signal?: AbortSignal) => {
  const response = await fetchMedia(url, { signal });
  if (!response.ok) throw new Error(`Media request failed (${response.status})`);
  const total = Number(response.headers.get('Content-Length')) || expected;
  if (!response.body) {
    const blob = await response.blob();
    onProgress(100);
    return blob;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as Uint8Array<ArrayBuffer>);
    received += value.length;
    if (total > 0) onProgress(Math.min(100, (received / total) * 100));
  }
  return new Blob(chunks);
};

export const decryptVideo = async (
  url: string, file: EncryptedFileInfo, mimetype: string, size: number, onProgress: (percent: number) => void, signal?: AbortSignal,
) => (
  decryptMedia(await downloadCiphertext(url, size, onProgress, signal), file, mimetype)
);

export const useEncryptedPoster = (item: MediaContent | null | undefined, attachments: EncryptedAttachment[]) => {
  const thumbnail = item?.info.thumbnail_file;
  const type = item?.info.thumbnail_info?.mimetype ?? 'image/webp';
  const [source, setSource] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!thumbnail) return undefined;
    const url = partUrl(attachments, thumbnail.url);
    if (!url) return undefined;
    const lease = acquireDecryptedMedia(url, thumbnail, type);
    let live = true;
    lease.promise.then((decrypted) => { if (live) setSource({ id: thumbnail.url, url: decrypted }); }, () => undefined);
    return () => {
      live = false;
      lease.release();
    };
  }, [attachments, thumbnail, type]);
  const decrypted = source && thumbnail && source.id === thumbnail.url ? source.url : undefined;
  return decrypted ?? placeholderDataURL(item?.info['io.messenger.thumbhash']);
};

export interface VideoSource { url: string; file: EncryptedFileInfo; mimetype: string; size: number }

export const playbackSource = (item: MediaContent, url: string, attachments: EncryptedAttachment[], playable = canPlayVideo): VideoSource => {
  const copy = item.info['io.messenger.display_file'];
  const copyInfo = item.info['io.messenger.display_info'];
  if (copy && copyInfo && playable(copyInfo.mimetype)) {
    return { url: partUrl(attachments, copy.url), file: copy, mimetype: copyInfo.mimetype, size: copyInfo.size };
  }
  return { url, file: item.file, mimetype: item.info.mimetype, size: item.info.size };
};
