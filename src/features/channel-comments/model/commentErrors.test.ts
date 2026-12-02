import { describe, expect, it } from 'vitest';
import { ContractProblem } from '@/shared/api/tasks';
import { commentErrorOf, slowModeLabel } from './commentErrors';

const units = { seconds: '{count} s', minutes: '{count} min', hours: '{count} h' };

describe('commentErrorOf', () => {
  it('reads slow mode from 429', () => {
    expect(commentErrorOf(new ContractProblem(429, { code: 'rate_limited' }), true)).toBe('slow');
  });

  it('tells a ban from comments being off by what the client knows', () => {
    const forbidden = new ContractProblem(403, { code: 'forbidden' });
    expect(commentErrorOf(forbidden, true)).toBe('banned');
    expect(commentErrorOf(forbidden, false)).toBe('off');
  });

  it('reports an account restriction', () => {
    expect(commentErrorOf(new ContractProblem(403, { code: 'account_restricted' }), true)).toBe('restricted');
  });

  it('falls back to a generic failure', () => {
    expect(commentErrorOf(new ContractProblem(500, null), true)).toBe('failed');
    expect(commentErrorOf(new Error('offline'), true)).toBe('failed');
  });
});

describe('slowModeLabel', () => {
  it('uses the largest whole unit', () => {
    expect([10, 30, 60, 300, 900, 3600].map((value) => slowModeLabel(value, units))).toEqual(['10 s', '30 s', '1 min', '5 min', '15 min', '1 h']);
  });
});
