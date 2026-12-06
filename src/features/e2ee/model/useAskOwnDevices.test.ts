import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markPasswordSignIn, takePasswordSignIn } from '@/shared/auth/passwordSignIn';
import { useAskOwnDevices } from './useAskOwnDevices';

const mocks = vi.hoisted(() => ({
  status: vi.fn(), ask: vi.fn(), state: { value: { status: 'ready' } as { status: string } },
  runtime: { use: vi.fn() },
}));

vi.mock('./useE2eeSession', () => ({
  useE2eeSession: () => ({ session: { runtime: mocks.runtime, verificationFlow: { askOwnDevices: mocks.ask } }, state: mocks.state.value }),
}));
vi.mock('./setup', () => ({ readProtection: mocks.status }));
vi.mock('./keyApi', () => ({ keyApi: {} }));

describe('useAskOwnDevices', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    takePasswordSignIn();
    mocks.state.value = { status: 'ready' };
  });

  it('asks the other signed-in devices right after a password sign-in on a device without the keys', async () => {
    mocks.status.mockResolvedValue('other-device');
    mocks.ask.mockResolvedValue(true);
    markPasswordSignIn();
    const onNoOtherDevice = vi.fn();
    renderHook(() => useAskOwnDevices(onNoOtherDevice));
    await waitFor(() => expect(mocks.ask).toHaveBeenCalledTimes(1));
    expect(onNoOtherDevice).not.toHaveBeenCalled();
  });

  it('goes straight to the other options when no other device can answer', async () => {
    mocks.status.mockResolvedValue('other-device');
    mocks.ask.mockResolvedValue(false);
    markPasswordSignIn();
    const onNoOtherDevice = vi.fn();
    renderHook(() => useAskOwnDevices(onNoOtherDevice));
    await waitFor(() => expect(onNoOtherDevice).toHaveBeenCalledTimes(1));
  });

  it('waits until encryption is ready and asks nothing on an account without protection or a device with the keys', async () => {
    mocks.state.value = { status: 'starting' };
    mocks.status.mockResolvedValueOnce('off').mockResolvedValueOnce('on');
    markPasswordSignIn();
    const onNoOtherDevice = vi.fn();
    const hook = renderHook(() => useAskOwnDevices(onNoOtherDevice));
    expect(mocks.status).not.toHaveBeenCalled();
    mocks.state.value = { status: 'ready' };
    hook.rerender();
    await waitFor(() => expect(mocks.status).toHaveBeenCalledTimes(1));
    markPasswordSignIn();
    await waitFor(() => expect(mocks.status).toHaveBeenCalledTimes(2));
    expect(mocks.ask).not.toHaveBeenCalled();
    expect(onNoOtherDevice).not.toHaveBeenCalled();
  });

  it('asks nothing after a passkey or QR sign-in', () => {
    renderHook(() => useAskOwnDevices(vi.fn()));
    expect(mocks.status).not.toHaveBeenCalled();
  });
});
