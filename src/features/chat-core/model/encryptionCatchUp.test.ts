import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '@/entities/message';
import { ENCRYPTION_CATCH_UP_LIMIT_MS, useEncryptionCatchUp } from './encryptionCatchUp';

const reply = { id: '-17', client_temp_id: '-17', content: 'reply right after accepting', type: 'message', is_own: true } as Message;

const setup = (encrypted = false, refresh = vi.fn().mockResolvedValue(true)) => {
  const resend = vi.fn();
  const fail = vi.fn();
  const view = renderHook(({ on }) => useEncryptionCatchUp({ encrypted: on, messages: [reply], refresh, resend, fail }), { initialProps: { on: encrypted } });
  return { ...view, resend, fail, refresh };
};

describe('useEncryptionCatchUp', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('keeps a message the server refused as plain text and sends it again once the chat is known to be encrypted', async () => {
    const { result, rerender, resend, fail, refresh } = setup();
    let handled = false;
    await act(async () => { handled = result.current('-17', 'chat_encrypted'); });
    expect(handled).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(resend).not.toHaveBeenCalled();
    rerender({ on: true });
    expect(resend).toHaveBeenCalledExactlyOnceWith(reply);
    await act(async () => { vi.advanceTimersByTime(ENCRYPTION_CATCH_UP_LIMIT_MS); });
    expect(fail).not.toHaveBeenCalled();
  });

  it('sends again at once when this device already knows the chat is encrypted', () => {
    const { result, resend, refresh } = setup(true);
    expect(result.current('-17', 'chat_encrypted')).toBe(true);
    expect(resend).toHaveBeenCalledExactlyOnceWith(reply);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('leaves every other error to the normal failure path', () => {
    const { result, resend, refresh } = setup();
    expect(result.current('-17', 'chat_not_encrypted')).toBe(false);
    expect(result.current('-17', undefined)).toBe(false);
    expect(resend).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('shows the error when the chat turns out not to be encrypted', async () => {
    const { result, resend, fail } = setup(false, vi.fn().mockResolvedValue(false));
    await act(async () => { result.current('-17', 'chat_encrypted'); });
    expect(fail).toHaveBeenCalledExactlyOnceWith('-17');
    expect(resend).not.toHaveBeenCalled();
  });

  it('shows the error when the chat cannot be read', async () => {
    const { result, fail } = setup(false, vi.fn().mockRejectedValue(new TypeError('offline')));
    await act(async () => { result.current('-17', 'chat_encrypted'); });
    expect(fail).toHaveBeenCalledExactlyOnceWith('-17');
  });

  it('shows the error when the switch does not arrive in time', async () => {
    const { result, rerender, resend, fail } = setup(false, vi.fn().mockResolvedValue(undefined));
    await act(async () => { result.current('-17', 'chat_encrypted'); });
    await act(async () => { vi.advanceTimersByTime(ENCRYPTION_CATCH_UP_LIMIT_MS); });
    expect(fail).toHaveBeenCalledExactlyOnceWith('-17');
    rerender({ on: true });
    expect(resend).not.toHaveBeenCalled();
  });

  it('tries only once per message, so a second refusal shows the error', async () => {
    const { result, rerender } = setup();
    await act(async () => { result.current('-17', 'chat_encrypted'); });
    rerender({ on: true });
    expect(result.current('-17', 'chat_encrypted')).toBe(false);
  });
});
