import { describe, expect, it } from 'vitest';
import { cleanTag, knownCategory } from './channelTopics';

describe('channel topics', () => {
  it('cleans a tag the way the server does', () => {
    expect(cleanTag('#Game Dev')).toBe('gamedev');
    expect(cleanTag('  Rust! ')).toBe('rust');
    expect(cleanTag('Кино2026')).toBe('кино2026');
    expect(cleanTag('#!?')).toBeNull();
    expect(cleanTag('a'.repeat(25))).toBeNull();
    expect(cleanTag('a'.repeat(24))).toBe('a'.repeat(24));
  });

  it('treats an unknown category like other and a missing one as none', () => {
    expect(knownCategory('tech')).toBe('tech');
    expect(knownCategory('cooking')).toBe('other');
    expect(knownCategory(null)).toBeNull();
    expect(knownCategory('')).toBeNull();
  });
});
