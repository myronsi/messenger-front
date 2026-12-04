import { describe, expect, it } from 'vitest';
import { topicsErrorOf } from './topicsError';

const problem = (status: number, message?: string) => ({
  status, data: { status, code: status === 422 ? 'validation_failed' : 'forbidden', errors: message ? [{ field: '', message }] : undefined },
});

describe('topicsErrorOf', () => {
  it('names a blocked tag', () => {
    expect(topicsErrorOf(problem(422, 'a tag is not allowed'))).toBe('blocked');
  });

  it('tells a channel without a public name apart from other invalid input', () => {
    expect(topicsErrorOf(problem(422, 'only public channels have a category and tags'))).toBe('notPublic');
    expect(topicsErrorOf(problem(422, 'at most 5 tags'))).toBe('invalid');
    expect(topicsErrorOf(problem(422))).toBe('invalid');
  });

  it('maps a refused role and other failures', () => {
    expect(topicsErrorOf(problem(403))).toBe('forbidden');
    expect(topicsErrorOf({ status: 'FETCH_ERROR', error: 'offline' })).toBe('failed');
  });
});
