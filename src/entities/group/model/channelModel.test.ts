import { describe, expect, it } from 'vitest';
import { cleanTag, knownCategory } from './channelTopics';
import { isAdultChannel, isSuspendedChannel } from './channelFlags';

describe('channel flags', () => {
  it('labels a channel 18+ when the owner or moderation says so', () => {
    expect(isAdultChannel({ sensitive: true })).toBe(true);
    expect(isAdultChannel({ sensitive: false, sensitive_by_staff: true })).toBe(true);
    expect(isAdultChannel({ sensitive: false })).toBe(false);
    expect(isAdultChannel(null)).toBe(false);
  });

  it('knows a suspended channel', () => {
    expect(isSuspendedChannel({ suspended: true })).toBe(true);
    expect(isSuspendedChannel(undefined)).toBe(false);
  });
});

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
