import type { Translations } from '@/shared/contexts/LanguageContext';
import { richLabel } from './richMessage';
import type { LocationCreate, MessageLocation } from './richTypes';
import type { MessageSticker } from './types';

export const STICKER_MSGTYPE = 'io.messenger.sticker';
export const LOCATION_MSGTYPE = 'm.location';
export const CONTACT_MSGTYPE = 'io.messenger.contact';
export const SEALED_TYPES = new Set([STICKER_MSGTYPE, LOCATION_MSGTYPE, CONTACT_MSGTYPE]);

const TITLE_MAX = 100;

type Content = Record<string, unknown>;
type Words = Pick<Translations, 'contactShare' | 'locationShare' | 'sticker'>;

const ID = /^\d{1,20}$/;
const PACK_SLUG = /^[A-Za-z0-9]{8,32}$/;

export interface SealedSticker {
  stickerId: string;
  packId: string | null;
  packSlug: string | null;
  emoji: string;
}

export const stickerContent = ({ id, pack_id: packId, pack_slug: packSlug, emoji }: Pick<MessageSticker, 'id' | 'pack_id' | 'pack_slug' | 'emoji'>) => ({
  msgtype: STICKER_MSGTYPE,
  body: emoji,
  sticker_id: String(id),
  pack_id: packId == null ? null : String(packId),
  pack_slug: packSlug || null,
});

export const locationContent = ({ latitude, longitude, accuracy_m: accuracy, title }: LocationCreate) => ({
  msgtype: LOCATION_MSGTYPE,
  body: title ? `📍 ${title}` : '📍',
  geo_uri: `geo:${latitude},${longitude}${accuracy ? `;u=${accuracy}` : ''}`,
  lat: latitude,
  lon: longitude,
  accuracy_m: accuracy ?? null,
  title: title ?? null,
});

export const contactContent = (userId: string) => ({ msgtype: CONTACT_MSGTYPE, body: '👤', user_id: userId });

const finite = (value: unknown, limit: number): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;

export const sealedLocation = (content: Content): MessageLocation | null => {
  if (content.msgtype !== LOCATION_MSGTYPE || !finite(content.lat, 90) || !finite(content.lon, 180)) return null;
  const accuracy = finite(content.accuracy_m, 1e6) && content.accuracy_m >= 0 ? content.accuracy_m : null;
  const title = typeof content.title === 'string' && content.title.trim() ? content.title.trim().slice(0, TITLE_MAX) : null;
  return { latitude: content.lat, longitude: content.lon, accuracy_m: accuracy, title, map: null };
};

export const sealedContactId = (content: Content): string | null => (
  content.msgtype === CONTACT_MSGTYPE && typeof content.user_id === 'string' && /^\d{1,20}$/.test(content.user_id) ? content.user_id : null
);

const matching = (value: unknown, pattern: RegExp) => (typeof value === 'string' && pattern.test(value) ? value : null);

export const sealedSticker = (content: Content): SealedSticker | null => {
  const stickerId = content.msgtype === STICKER_MSGTYPE ? matching(content.sticker_id, ID) : null;
  if (!stickerId) return null;
  return {
    stickerId,
    packId: matching(content.pack_id, ID),
    packSlug: matching(content.pack_slug, PACK_SLUG),
    emoji: typeof content.body === 'string' ? content.body : '',
  };
};

export const sealedLabel = (content: Content, text: string, words: Words): string | null => {
  if (content.msgtype === STICKER_MSGTYPE) return `${text} ${words.sticker}`.trim();
  const location = sealedLocation(content);
  if (location) return richLabel({ location }, words);
  if (sealedContactId(content)) return `👤 ${words.contactShare.label}`;
  return null;
};
