import { mediaItems, parseMediaContent, type DeclaredAttachment } from '@/shared/e2eeMedia/parseContent';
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

export const mediaPreview = (message: Pick<Message, 'content'>, content: Record<string, unknown>, caption: string) => {
  const parsed = encryptedMedia(content, encryptedAttachments(message));
  if (!parsed) return null;
  const names = mediaItems(parsed).map((item) => item.info['io.messenger.filename']).filter(Boolean).join(', ');
  return [names, caption.trim()].filter(Boolean).join(' · ');
};
