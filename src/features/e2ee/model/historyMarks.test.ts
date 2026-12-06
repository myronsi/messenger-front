import { beforeEach, describe, expect, it } from 'vitest';
import { storedHistoryMarks } from './historyMarks';

describe('history sharing marks', () => {
  beforeEach(() => localStorage.clear());

  it('keeps marks per user across reloads and drops marks older than 60 days', () => {
    let user: string | null = '1001';
    let now = Date.parse('2026-12-06T10:00:00Z');
    const marks = storedHistoryMarks(() => user, () => now);

    marks.add('share:77:5:9');
    expect(storedHistoryMarks(() => '1001').has('share:77:5:9')).toBe(true);
    user = '1002';
    expect(marks.has('share:77:5:9')).toBe(false);

    user = '1001';
    now += 61 * 24 * 60 * 60 * 1000;
    marks.add('share:77:6:10');
    expect(marks.has('share:77:5:9')).toBe(false);
    expect(marks.has('share:77:6:10')).toBe(true);
  });

  it('marks nothing while signed out and survives broken stored data', () => {
    const marks = storedHistoryMarks(() => null);
    marks.add('share:77:5:9');
    expect(localStorage.length).toBe(0);

    localStorage.setItem('e2ee-history-marks:1001', 'not json');
    expect(storedHistoryMarks(() => '1001').has('share:77:5:9')).toBe(false);
  });
});
