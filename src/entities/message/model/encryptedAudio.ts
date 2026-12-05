import type { EntityId } from '@/shared/api/entityId';
import type { MediaContent } from '@/shared/e2eeMedia/content';
import { mediaItems, shownAsFile } from '@/shared/e2eeMedia/parseContent';
import { envelopeText } from '@/shared/lib/encryptedText';
import { resolveMediaUrl } from '@/shared/lib/resolveMediaUrl';
import type { AudioTrack } from './audioTypes';
import { encryptedAttachments, encryptedMedia, type EncryptedAttachment } from './encryptedMedia';
import { envelopeOf } from './encryptedMessage';
import type { Message } from './types';

export interface ShownMedia {
  item: MediaContent;
  url: string;
  voice: boolean;
  attachments: EncryptedAttachment[];
}

type Source = Pick<Message, 'id' | 'encrypted' | 'chat_id' | 'sender_id' | 'timestamp' | 'is_deleted' | 'content'>;

export const shownMedia = (message: Pick<Message, 'content'>, content: Record<string, unknown>): ShownMedia[] => {
  const attachments = encryptedAttachments(message);
  const parsed = encryptedMedia(content, attachments);
  if (!parsed) return [];
  return mediaItems(parsed).map((original) => {
    const declared = attachments.find((attachment) => attachment.id === original.file.url)?.kind;
    const item = shownAsFile(original, declared);
    return {
      item, attachments, voice: item.msgtype === 'm.audio' && item['io.messenger.voice'] === true,
      url: resolveMediaUrl(attachments.find((attachment) => attachment.id === original.file.url)?.url ?? ''),
    };
  });
};

export const partUrl = (attachments: EncryptedAttachment[], id: string) => resolveMediaUrl(attachments.find((attachment) => attachment.id === id)?.url ?? '');

export const seconds = (ms?: number) => (ms && ms > 0 ? ms / 1000 : undefined);

export const decryptedContent = (message: Source) => {
  const read = envelopeOf(message);
  const state = read ? envelopeText(read) : null;
  return state?.kind === 'text' && state.content ? { content: state.content, caption: state.text } : null;
};

const withoutExtension = (name: string) => name.replace(/\.[^.]+$/, '') || name;

export const encryptedTrack = (id: EntityId, shown: ShownMedia, title: { voice: string; sender?: string }, chatId?: EntityId): AudioTrack | null => {
  const { item, voice, url } = shown;
  if (item.msgtype !== 'm.audio' || !url) return null;
  const name = item.info['io.messenger.filename'] ?? '';
  return {
    id,
    src: url,
    title: voice ? [title.sender, title.voice].filter(Boolean).join(' · ') : withoutExtension(name) || title.voice,
    kind: voice ? 'voice' : 'music',
    duration: seconds(item.info.duration),
    origin: voice ? undefined : title.sender || undefined,
    encrypted: { file: item.file, mimetype: item.info.mimetype },
    ...(chatId !== undefined ? { chatId } : {}),
  };
};

export const encryptedAudioTrack = (message: Source & Pick<Message, 'sender'>, voiceTitle: string, chatId?: EntityId): AudioTrack | null => {
  if (!message.encrypted || message.is_deleted) return null;
  const decrypted = decryptedContent(message);
  const first = decrypted ? shownMedia(message, decrypted.content)[0] : undefined;
  return first ? encryptedTrack(message.id, first, { voice: voiceTitle, sender: message.sender }, chatId) : null;
};
