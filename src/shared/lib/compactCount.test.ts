import { describe, expect, it } from 'vitest';
import { compactCount } from './compactCount';

describe('compactCount', () => {
  it.each([
    [0, '0'], [7, '7'], [999, '999'], [1000, '1K'], [1234, '1.2K'], [1999, '1.9K'], [12_345, '12.3K'],
    [123_456, '123K'], [999_999, '999K'], [1_000_000, '1M'], [3_456_789, '3.4M'], [2_100_000_000, '2.1B'], [-3, '0'],
  ])('shows %d as %s', (count, label) => {
    expect(compactCount(count)).toBe(label);
  });
});
