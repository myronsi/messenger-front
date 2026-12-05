import { describe, expect, it } from 'vitest';
import { refusedFranked } from './frankedReport';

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
