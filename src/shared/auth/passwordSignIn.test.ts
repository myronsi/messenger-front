import { describe, expect, it } from 'vitest';
import { markPasswordSignIn, takePasswordSignIn } from './passwordSignIn';

describe('fresh password sign-in', () => {
  it('is taken once', () => {
    markPasswordSignIn(1_000);
    expect(takePasswordSignIn(2_000)).toBe(true);
    expect(takePasswordSignIn(2_000)).toBe(false);
  });

  it('counts no longer after five minutes', () => {
    markPasswordSignIn(0);
    expect(takePasswordSignIn(5 * 60_000 + 1)).toBe(false);
    expect(takePasswordSignIn(5 * 60_000 + 1)).toBe(false);
  });
});
