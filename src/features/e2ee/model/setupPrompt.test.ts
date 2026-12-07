import { describe, expect, it, vi } from 'vitest';
import { isSetupRequired, setupDeadline, SETUP_GRACE_MS } from '@/shared/lib/e2eeSetupPrompt';
import { firstSetupPrompt } from './setupPromptDate';

const DAY = 24 * 60 * 60 * 1000;

describe('setup prompt deadline', () => {
  it('allows later for seven days from the first prompt, then requires the setup', () => {
    const first = Date.parse('2026-12-07T10:00:00Z');
    expect(SETUP_GRACE_MS).toBe(7 * DAY);
    expect(setupDeadline(first)).toBe(first + 7 * DAY);
    expect(isSetupRequired(first, first + 7 * DAY - 1)).toBe(false);
    expect(isSetupRequired(first, first + 7 * DAY)).toBe(true);
    expect(isSetupRequired(null, first + 30 * DAY)).toBe(false);
  });

  it('keeps the date another device stored and does not write a new one', async () => {
    const api = { read: vi.fn(async () => '2026-12-01T08:00:00Z'), mark: vi.fn() };
    await expect(firstSetupPrompt(api, Date.parse('2026-12-07T10:00:00Z'))).resolves.toBe(Date.parse('2026-12-01T08:00:00Z'));
    expect(api.mark).not.toHaveBeenCalled();
  });

  it('stores the first prompt and counts from the value the server kept', async () => {
    const now = Date.parse('2026-12-07T10:00:00Z');
    const api = { read: vi.fn(async () => null), mark: vi.fn(async () => '2026-12-07T09:59:58Z') };
    await expect(firstSetupPrompt(api, now)).resolves.toBe(Date.parse('2026-12-07T09:59:58Z'));
    expect(api.mark).toHaveBeenCalledWith('2026-12-07T10:00:00.000Z');
  });

  it('counts from now when the server sends no date back', async () => {
    const now = Date.parse('2026-12-07T10:00:00Z');
    await expect(firstSetupPrompt({ read: async () => null, mark: async () => null }, now)).resolves.toBe(now);
  });
});
