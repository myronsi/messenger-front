import { describe, expect, it } from 'vitest';
import type { GlobalSearchHit } from '@/entities/message';
import { hitParts, queryParts } from './searchHits';

const marked = (parts: { text: string; match: boolean }[]) => parts.filter((part) => part.match).map((part) => part.text);

describe('search hit highlight', () => {
  it('marks word starts, and inside words only when asked', () => {
    expect(marked(queryParts('Die Weltmeisterschaft beginnt', 'welt beg'))).toEqual(['Welt', 'beg']);
    expect(marked(queryParts('Die Weltmeisterschaft beginnt', 'meister'))).toEqual([]);
    expect(marked(queryParts('Die Weltmeisterschaft beginnt', 'meister', true))).toEqual(['meister']);
  });

  it('marks inside words for decrypted hits of encrypted chats', () => {
    const hit = {
      chatId: '1', highlight: null,
      message: { id: '1', content: '', encrypted: { ciphertext: 'c' }, decrypted_text: 'Weltmeisterschaft', sender: 'A', timestamp: '', type: 'message', read_by: [] },
    } as unknown as GlobalSearchHit;
    expect(marked(hitParts(hit, 'meister'))).toEqual(['meister']);
  });
});
