import { useRef } from 'react';
import { openStickerPack, StickerImage } from '@/entities/sticker';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { LONG_PRESS_MS } from '@/shared/lib/useLongPress';
import type { MessageSticker } from '../model/types';

interface StickerMessageProps {
  sticker: MessageSticker;
  onBroken?: () => void;
}

export const StickerMessage = ({ sticker, onBroken }: StickerMessageProps) => {
  const { translations } = useLanguage();
  const touchedAt = useRef<number | null>(null);
  const ref = sticker.pack_slug ? { slug: sticker.pack_slug } : sticker.pack_id ? { packId: String(sticker.pack_id) } : null;
  const still = sticker.is_animated && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? sticker.panel_url : undefined;
  const image = <StickerImage url={sticker.message_url ?? sticker.image_url} stillUrl={still} emoji={sticker.emoji} onBroken={onBroken} className="h-40 w-40 max-w-full" />;
  if (!ref) return <div data-testid="sticker-message">{image}</div>;
  return (
    <button
      type="button"
      data-testid="sticker-message"
      aria-label={translations.stickerLabel.replace('{emoji}', sticker.emoji)}
      className="block rounded-xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      onTouchStart={() => { touchedAt.current = Date.now(); }}
      onClick={(event) => {
        const pressed = touchedAt.current;
        touchedAt.current = null;
        if (pressed !== null && Date.now() - pressed >= LONG_PRESS_MS) return;
        event.stopPropagation();
        openStickerPack(ref);
      }}
    >
      {image}
    </button>
  );
};
