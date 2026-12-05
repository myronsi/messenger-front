import { describe, expect, it } from 'vitest';
import { isE2eeEnabled } from './e2eeFlag';

describe('isE2eeEnabled', () => {
  it('follows VITE_E2EE when it is set', () => {
    expect(isE2eeEnabled({ DEV: false, MODE: 'production', VITE_E2EE: 'true' })).toBe(true);
    expect(isE2eeEnabled({ DEV: true, MODE: 'development', VITE_E2EE: 'false' })).toBe(false);
  });

  it('is on in dev builds and off in production, mobile and test builds without it', () => {
    expect(isE2eeEnabled({ DEV: true, MODE: 'development' })).toBe(true);
    expect(isE2eeEnabled({ DEV: false, MODE: 'production' })).toBe(false);
    expect(isE2eeEnabled({ DEV: false, MODE: 'mobile' })).toBe(false);
    expect(isE2eeEnabled({ DEV: true, MODE: 'test' })).toBe(false);
    expect(isE2eeEnabled({ DEV: false, MODE: 'production', VITE_E2EE: '' })).toBe(false);
  });
});
