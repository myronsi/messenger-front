import type { components } from '@/shared/api/generated/schema';

export type ChannelCategory = components['schemas']['ChannelCategory'];

export const CHANNEL_CATEGORIES: readonly ChannelCategory[] = [
  'news', 'tech', 'science', 'education', 'business', 'finance', 'gaming', 'music', 'movies_tv',
  'art_design', 'books', 'sports', 'health_fitness', 'food', 'travel', 'other',
];

export const MAX_CHANNEL_TAGS = 5;
export const MAX_TAG_LENGTH = 24;

export const knownCategory = (value: string | null | undefined): ChannelCategory | null => {
  if (!value) return null;
  return (CHANNEL_CATEGORIES as readonly string[]).includes(value) ? value as ChannelCategory : 'other';
};

export const cleanTag = (raw: string) => {
  const tag = [...raw.trim().replace(/^#/, '')].filter((char) => /[\p{L}\p{N}]/u.test(char)).join('').toLowerCase();
  return tag && [...tag].length <= MAX_TAG_LENGTH ? tag : null;
};
