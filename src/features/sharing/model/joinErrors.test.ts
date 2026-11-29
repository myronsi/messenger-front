import { describe, expect, it } from 'vitest';
import { ApiProblem } from '@/shared/api/problem';
import { joinErrorOf } from './joinErrors';

describe('joinErrorOf', () => {
  it.each([
    [{ status: 404 }, 'not_found'],
    [{ status: 429 }, 'too_many'],
    [{ status: 403, data: { code: 'account_restricted' } }, 'restricted'],
    [{ status: 403, data: { code: 'forbidden' } }, 'banned'],
    [{ status: 409, data: { code: 'limit_reached' } }, 'full'],
    [{ status: 409, data: { code: 'conflict' } }, 'failed'],
    [new ApiProblem(409, { code: 'limit_reached', status: 409 }), 'full'],
    [new Error('offline'), 'failed'],
  ])('maps %j to %s', (error, expected) => {
    expect(joinErrorOf(error)).toBe(expected);
  });
});
