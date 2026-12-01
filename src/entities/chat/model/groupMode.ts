export const isChannelMode = (mode?: string | null) => mode === 'channel';

export const canPostAs = (mode: string | null | undefined, role: string | null | undefined) => (
  !isChannelMode(mode) || role === 'owner' || role === 'admin'
);

export const managesGroup = (role: string | null | undefined) => role === 'owner' || role === 'admin';

type CountWords = { one: string; few: string; many: string; other: string };

export const countLabel = (words: CountWords, count: number, locale: string, shown = String(count)) => {
  const category = new Intl.PluralRules(locale).select(count);
  return (category in words ? words[category as keyof CountWords] : words.other).replace('{count}', shown);
};
