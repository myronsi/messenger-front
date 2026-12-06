import { describe, expect, it } from 'vitest';
import { isEncryptedGroup } from './useGroupEncryption';

describe('isEncryptedGroup', () => {
  it('encrypts from the switch on and stops after the switch to a large group', () => {
    expect(isEncryptedGroup({ encrypted_since: null, encrypted_until: null })).toBe(false);
    expect(isEncryptedGroup({ encrypted_since: '2026-12-01T00:00:00Z', encrypted_until: null })).toBe(true);
    expect(isEncryptedGroup({ encrypted_since: '2026-12-01T00:00:00Z', encrypted_until: '2026-12-02T00:00:00Z' })).toBe(false);
  });
});
