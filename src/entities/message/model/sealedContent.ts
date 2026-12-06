import type { Translations } from '@/shared/contexts/LanguageContext';
import { richLabel } from './richMessage';
import type { LocationCreate, MessageLocation } from './richTypes';

export const STICKER_MSGTYPE = 'io.messenger.sticker';
export const LOCATION_MSGTYPE = 'm.location';
export const CONTACT_MSGTYPE = 'io.messenger.contact';
export const SEALED_TYPES = new Set([STICKER_MSGTYPE, LOCATION_MSGTYPE, CONTACT_MSGTYPE]);

const TITLE_MAX = 100;

type Content = Record<string, unknown>;
type Words = Pick<Translations, 'contactShare' | 'locationShare' | 'sticker'>;

export const stickerContent = (stickerId: string, emoji: string) => ({ msgtype: STICKER_MSGTYPE, body: emoji, sticker_id: stickerId });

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

export const sealedStickerId = (content: Content): string | null => (
  content.msgtype === STICKER_MSGTYPE && typeof content.sticker_id === 'string' ? content.sticker_id : null
);

export const sealedLabel = (content: Content, text: string, words: Words): string | null => {
  if (content.msgtype === STICKER_MSGTYPE) return `${text} ${words.sticker}`.trim();
  const location = sealedLocation(content);
  if (location) return richLabel({ location }, words);
  if (sealedContactId(content)) return `👤 ${words.contactShare.label}`;
  return null;
};
