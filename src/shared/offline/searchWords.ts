const MIN_WORD = 2;
const MAX_PREFIX = 10;
const PIECE = 3;
const LINK = /(?:https?:\/\/|www\.)[^\s<>"']/i;

export const words = (text: string) =>
  text.normalize('NFKC').toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= MIN_WORD);

const prefix = (word: string) => [...word].slice(0, MAX_PREFIX).join('');

export const indexWords = (text: string) => {
  const out = new Set<string>();
  for (const word of words(text)) {
    const chars = [...word];
    for (let length = MIN_WORD; length <= Math.min(chars.length, MAX_PREFIX); length += 1) out.add(chars.slice(0, length).join(''));
  }
  return [...out];
};

export const wordPieces = (word: string) => {
  const chars = [...word];
  const out = new Set<string>();
  for (let start = 0; start + PIECE <= chars.length; start += 1) out.add(chars.slice(start, start + PIECE).join(''));
  return [...out];
};

export const indexPieces = (text: string) => {
  const out = new Set<string>();
  for (const word of words(text)) if ([...word].length > PIECE) wordPieces(word).forEach((piece) => out.add(piece));
  return [...out];
};

export const queryWords = (query: string) => [...new Set(words(query).map(prefix))];

export interface QueryTerm {
  prefix: string;
  pieces: string[];
}

export const queryTerms = (query: string): QueryTerm[] => [...new Set(words(query))]
  .map((word) => ({ prefix: prefix(word), pieces: [...word].length >= PIECE ? wordPieces(word) : [] }));

export const matchesQuery = (text: string, query: string, inside = false) => {
  const haystack = words(text);
  return words(query).every((word) => haystack.some((candidate) => (inside ? candidate.includes(word) : candidate.startsWith(word))));
};

export const hasLink = (text: string) => LINK.test(text);
