import { describe, expect, it } from 'vitest';
import { hasLink, indexPieces, matchesQuery, queryTerms, wordPieces } from './searchWords';

describe('3-letter pieces', () => {
  it('cuts every word of 4 or more characters into 3-character pieces, once', () => {
    expect(wordPieces('meister')).toEqual(['mei', 'eis', 'ist', 'ste', 'ter']);
    expect(indexPieces('Haha haha')).toEqual(['hah', 'aha']);
  });

  it('takes no pieces from words of 3 characters or less', () => {
    expect(indexPieces('the cat is on a mat')).toEqual([]);
    expect(indexPieces('und auch')).toEqual(['auc', 'uch']);
  });

  it('handles umlauts, Cyrillic and digits as letters', () => {
    expect(indexPieces('Größe')).toEqual(['grö', 'röß', 'öße']);
    expect(indexPieces('Привет')).toEqual(['при', 'рив', 'иве', 'вет']);
    expect(indexPieces('room 2048')).toEqual(['roo', 'oom', '204', '048']);
  });

  it('turns a query into prefixes and pieces, pieces only from 3 characters on', () => {
    expect(queryTerms('Weltmeisterschaft ab')).toEqual([
      { prefix: 'weltmeiste', pieces: wordPieces('weltmeisterschaft') },
      { prefix: 'ab', pieces: [] },
    ]);
    expect(queryTerms('eis')).toEqual([{ prefix: 'eis', pieces: ['eis'] }]);
  });

  it('confirms a word start, or anywhere inside a word when asked', () => {
    expect(matchesQuery('Die Weltmeisterschaft beginnt', 'meister')).toBe(false);
    expect(matchesQuery('Die Weltmeisterschaft beginnt', 'meister', true)).toBe(true);
    expect(matchesQuery('Die Weltmeisterschaft beginnt', 'welt beg', true)).toBe(true);
    expect(matchesQuery('meister eis', 'meistereis', true)).toBe(false);
  });

  it('notices web links', () => {
    expect(hasLink('see https://example.com')).toBe(true);
    expect(hasLink('www.example.org')).toBe(true);
    expect(hasLink('no link here')).toBe(false);
  });
});
