import type { Translations } from '@/shared/contexts/LanguageContext';
import type { MediaContent } from '@/shared/e2eeMedia/content';
import { declaredMatches, mediaItems, parseMediaContent, type DeclaredAttachment } from '@/shared/e2eeMedia/parseContent';
import type { Message } from './types';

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

export type MediaLabels = Pick<Translations, 'voiceMessagePreview' | 'videoMessagePreview' | 'audioMessagePreview'>;

const itemLabel = (item: MediaContent, attachments: DeclaredAttachment[], labels?: MediaLabels) => {
  const name = item.info['io.messenger.filename'];
  const declared = attachments.find((attachment) => attachment.id === item.file.url)?.kind;
  if (!labels || !declaredMatches(item, declared)) return name;
  if (declared === 'voice') return labels.voiceMessagePreview;
  if (declared === 'video') return labels.videoMessagePreview;
  if (declared === 'audio') return name || labels.audioMessagePreview;
  return name;
};

export const mediaPreview = (message: Pick<Message, 'content'>, content: Record<string, unknown>, caption: string, labels?: MediaLabels) => {
  const attachments = encryptedAttachments(message);
  const parsed = encryptedMedia(content, attachments);
  if (!parsed) return null;
  const names = mediaItems(parsed).map((item) => itemLabel(item, attachments, labels)).filter(Boolean).join(', ');
  return [names, caption.trim()].filter(Boolean).join(' · ');
};
