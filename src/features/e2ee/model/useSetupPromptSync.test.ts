import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetE2eeSetupState, setE2eeSetupState } from '@/shared/lib/e2eeSetupState';
import { getSetupPrompt, resetSetupPrompt } from '@/shared/lib/e2eeSetupPrompt';
import { useSetupPromptSync } from './useSetupPromptSync';

const running = { value: false };
const session = { runtime: { sessionKey: () => ({}) } };

vi.mock('@/shared/lib/e2eeFlag', () => ({ isE2eeEnabled: () => true }));
vi.mock('./useE2eeSession', () => ({ useE2eeSession: () => ({ session, state: { status: 'ready' } }) }));
vi.mock('./setup', () => ({ isSetupRunning: () => running.value }));

const FIRST = Date.parse('2026-12-01T08:00:00Z');

describe('useSetupPromptSync', () => {
  beforeEach(() => {
    running.value = false;
    resetE2eeSetupState();
    resetSetupPrompt();
  });

  it('opens the setup once with the stored first-prompt date when this account still needs it', async () => {
    const load = vi.fn(async () => FIRST);
    const { rerender } = renderHook(() => useSetupPromptSync(load));
    act(() => setE2eeSetupState('needed'));
    await waitFor(() => expect(getSetupPrompt()).toEqual({ asked: true, open: true, firstPromptedAt: FIRST }));
    rerender();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('stays closed for an account that is set up, also when a group later asks for setup', async () => {
    const load = vi.fn(async () => FIRST);
    renderHook(() => useSetupPromptSync(load));
    act(() => setE2eeSetupState('done'));
    act(() => setE2eeSetupState('needed'));
    await Promise.resolve();
    expect(load).not.toHaveBeenCalled();
    expect(getSetupPrompt().open).toBe(false);
  });

  it('waits while the sign-up setup is still running', async () => {
    running.value = true;
    const load = vi.fn(async () => FIRST);
    renderHook(() => useSetupPromptSync(load));
    act(() => setE2eeSetupState('needed'));
    await Promise.resolve();
    expect(load).not.toHaveBeenCalled();
  });

  it('still opens the setup when the date cannot be loaded', async () => {
    renderHook(() => useSetupPromptSync(async () => { throw new Error('offline'); }));
    act(() => setE2eeSetupState('needed'));
    await waitFor(() => expect(getSetupPrompt()).toEqual({ asked: true, open: true, firstPromptedAt: null }));
  });
});
