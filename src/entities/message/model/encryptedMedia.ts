import type { Translations } from '@/shared/contexts/LanguageContext';
import type { MediaContent, PartInfo } from '@/shared/e2eeMedia/content';
import { decryptedSource } from '@/shared/e2eeMedia/decryptedSource';
import type { EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';
import { declaredMatches, mediaItems, parseMediaContent, shownAsFile, type DeclaredAttachment } from '@/shared/e2eeMedia/parseContent';
import type { EnvelopeText } from '@/shared/lib/encryptedText';
import { isDrawing, type Drawing } from '@/shared/ui/drawing';
import type { Message, MessageAttachment } from './types';

export type EncryptedAttachment = DeclaredAttachment & { url: string };

export const encryptedAttachments = (message: Pick<Message, 'content'>): EncryptedAttachment[] => {
  if (!message.content || typeof message.content === 'string') return [];
  const items = message.content.album ?? [message.content];
  return items.flatMap((item) => (item.attachment_id && item.kind
    ? [{ id: String(item.attachment_id), kind: item.kind, part: item.part ?? null, url: item.file_url }]
    : []));
};

export const encryptedMedia = (content: Record<string, unknown> | undefined, attachments: DeclaredAttachment[]) => (
  content ? parseMediaContent(content, attachments) : null
);

export type MediaLabels = Pick<Translations, 'voiceMessagePreview' | 'videoMessagePreview' | 'audioMessagePreview' | 'photoMessage' | 'albumMessage'>;

const itemLabel = (item: MediaContent, attachments: DeclaredAttachment[], labels?: MediaLabels) => {
  const name = item.info['io.messenger.filename'];
  const declared = attachments.find((attachment) => attachment.id === item.file.url)?.kind;
  if (!labels || !declaredMatches(item, declared)) return name;
  if (declared === 'voice') return labels.voiceMessagePreview;
  if (declared === 'video') return labels.videoMessagePreview;
  if (declared === 'audio') return name || labels.audioMessagePreview;
  return name;
};

export const shownItems = (message: Pick<Message, 'content'>, content: Record<string, unknown> | undefined) => {
  const attachments = encryptedAttachments(message);
  const parsed = encryptedMedia(content, attachments);
  if (!parsed) return null;
  const shown = mediaItems(parsed).map((item) => shownAsFile(item, attachments.find((attachment) => attachment.id === item.file.url)?.kind));
  return { parsed, attachments, shown };
};

export const mediaPreview = (message: Pick<Message, 'content'>, content: Record<string, unknown>, caption: string, labels?: MediaLabels) => {
  const found = shownItems(message, content);
  if (!found) return null;
  const { parsed, attachments, shown } = found;
  const label = labels && shown.every((item) => item.msgtype === 'm.image')
    ? (shown.length > 1 ? labels.albumMessage : labels.photoMessage)
    : mediaItems(parsed).map((item) => itemLabel(item, attachments, labels)).filter(Boolean).join(', ');
  return [label, caption.trim()].filter(Boolean).join(' · ');
};

const IMAGE_TYPE = /^image\/(jpeg|png|webp|gif|avif|bmp)$/;
const OCTET = 'application/octet-stream';

export interface EncryptedVisual {
  attachmentId: string;
  source: string;
  thumbnail?: string;
  display?: string;
  placeholder?: string;
  width?: number;
  height?: number;
  name: string;
  mimetype: string;
  size: number;
  drawing: Drawing | null;
}

const safeType = (type: string | undefined) => (type && IMAGE_TYPE.test(type) ? type : OCTET);

const partSource = (urlOf: (id: string) => string, file: EncryptedFile | undefined, info: PartInfo | undefined) => (
  file && info ? decryptedSource(urlOf(file.url), file, safeType(info.mimetype)) : undefined
);

export const encryptedVisual = (item: MediaContent, urlOf: (id: string) => string): EncryptedVisual => ({
  attachmentId: item.file.url,
  source: decryptedSource(urlOf(item.file.url), item.file, safeType(item.info.mimetype)),
  thumbnail: partSource(urlOf, item.info.thumbnail_file, item.info.thumbnail_info),
  display: partSource(urlOf, item.info['io.messenger.display_file'], item.info['io.messenger.display_info']),
  placeholder: item.info['io.messenger.thumbhash'],
  width: item.info.w,
  height: item.info.h,
  name: item.info['io.messenger.filename'] || '',
  mimetype: safeType(item.info.mimetype),
  size: item.info.size,
  drawing: isDrawing(item.info['io.messenger.drawing']) ? item.info['io.messenger.drawing'] : null,
});

export const visualAttachment = (visual: EncryptedVisual): MessageAttachment => ({
  kind: 'image', attachment_id: visual.attachmentId, file_url: visual.source, file_name: visual.name, file_type: visual.mimetype, file_size: visual.size,
  thumbnail_url: visual.thumbnail, display_url: visual.display, placeholder: visual.placeholder,
  image_width: visual.width, image_height: visual.height, drawing: visual.drawing,
});

export const encryptedLayout = (message: Pick<Message, 'content'>, state: EnvelopeText | null) => {
  if (state?.kind !== 'text' || !state.content) return null;
  const shown = shownItems(message, state.content)?.shown;
  return shown?.length && shown.every((item) => item.msgtype === 'm.image') ? { caption: !!state.text.trim() } : null;
};
