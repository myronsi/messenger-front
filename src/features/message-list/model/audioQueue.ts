import type { EntityId } from '@/shared/api/entityId';
import { encryptedAudioTrack, messageAudioTrack, type AudioTrack, type Message } from '@/entities/message';

const trackOf = (message: Message, voiceTitle: string, chatId?: EntityId) => (
  messageAudioTrack(message, voiceTitle, chatId) ?? encryptedAudioTrack(message, voiceTitle, chatId)
);

export const audioQueueFor = (messages: Message[], id: EntityId, voiceTitle: string, chatId?: EntityId) => {
  const index = messages.findIndex((message) => message.id === id);
  const track = index === -1 ? null : trackOf(messages[index], voiceTitle, chatId);
  if (!track) return null;
  const upcoming = messages.slice(index + 1)
    .map((message) => trackOf(message, voiceTitle, chatId))
    .filter((next): next is AudioTrack => next?.kind === track.kind);
  return { track, upcoming };
};
