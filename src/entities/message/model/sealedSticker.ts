import { useSealedStickerPack } from '@/entities/sticker';
import { stickerModel } from '@/shared/api/goModels';
import { useMessageEnvelope } from './encryptedMessage';
import { sealedSticker, type SealedSticker } from './sealedContent';
import type { Message, MessageSticker } from './types';

const legacySticker = (message: Message, sealed: SealedSticker) => (
  message.cleartext_sticker && String(message.cleartext_sticker.id) === sealed.stickerId ? message.cleartext_sticker : undefined
);

const placeholder = (sealed: SealedSticker): MessageSticker => ({
  id: sealed.stickerId, pack_id: sealed.packId ?? undefined, pack_slug: sealed.packSlug ?? undefined, emoji: sealed.emoji,
});

export const useMessageSticker = (message: Message): MessageSticker | undefined => {
  const sealedMessage = message.encrypted && message.sealed_sticker && !message.is_deleted ? message : null;
  const state = useMessageEnvelope(sealedMessage);
  const sealed = sealedMessage && state?.kind === 'text' && state.content ? sealedSticker(state.content) : null;
  const sentAt = Date.parse(message.timestamp);
  const ref = sealed?.packId ? { packId: sealed.packId, slug: sealed.packSlug } : null;
  const pack = useSealedStickerPack(ref, sealed?.stickerId ?? null, sentAt);
  if (!message.encrypted) return message.sticker;
  if (!sealed) return undefined;
  if (!sealed.packId) return legacySticker(message, sealed);
  const found = pack?.status === 'ready' ? pack.pack.stickers.find((item) => String(item.id) === sealed.stickerId) : undefined;
  if (found) return stickerModel(found);
  const checking = !pack || pack.status === 'loading' || (pack.status === 'ready' && pack.at < sentAt);
  return checking ? placeholder(sealed) : undefined;
};
