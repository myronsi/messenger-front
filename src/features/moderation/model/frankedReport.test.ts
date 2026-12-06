import { describe, expect, it } from 'vitest';
import { frankedRequestOf, refusedFranked } from './frankedReport';

const problem = (status: number, field: string) => ({ status, data: { code: 'validation_failed', errors: [{ field, message: 'does not check out' }] } });

describe('refusedFranked', () => {
  it('spots a 422 about the franked text, with or without a leading slash', () => {
    expect(refusedFranked(problem(422, 'franked'))).toBe(true);
    expect(refusedFranked(problem(422, '/franked/0/franking_key'))).toBe(true);
  });

  it('ignores other refusals and other errors', () => {
    expect(refusedFranked(problem(422, 'note'))).toBe(false);
    expect(refusedFranked(problem(400, 'franked'))).toBe(false);
    expect(refusedFranked({ status: 'FETCH_ERROR', error: 'Unable to reach the server.' })).toBe(false);
    expect(refusedFranked(null)).toBe(false);
  });
});

const KEY = 'A'.repeat(43);

describe('frankedRequestOf', () => {
  it('sends the decrypted text with the franking key from inside the ciphertext', () => {
    expect(frankedRequestOf({ kind: 'text', text: 'buy coins', confirmed: false, frankingKey: KEY, frankingCommitment: 'c' })).toEqual({ text: 'buy coins', franking_key: KEY });
  });

  it('gives nothing when the text cannot be checked', () => {
    expect(frankedRequestOf({ kind: 'text', text: 'buy coins', confirmed: true })).toBeNull();
    expect(frankedRequestOf({ kind: 'text', text: 'photo', confirmed: true, frankingKey: KEY, content: { msgtype: 'm.image' } })).toBeNull();
    for (const kind of ['waiting', 'failed', 'unverified', 'unavailable', 'reading'] as const) expect(frankedRequestOf({ kind })).toBeNull();
  });
});
