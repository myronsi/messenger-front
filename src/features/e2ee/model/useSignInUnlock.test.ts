import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dropSignInPrf, holdSignInPrf } from '@/shared/auth/historyUnlockPrf';
import { useSignInUnlock } from './useSignInUnlock';

const mocks = vi.hoisted(() => ({
  status: vi.fn(), unlock: vi.fn(), session: { value: { status: 'ready' } as { status: string } },
  runtime: { use: vi.fn(), keysChanged: vi.fn(), flushSoon: vi.fn() },
}));

vi.mock('./useE2eeSession', () => ({ useE2eeSession: () => ({ session: { runtime: mocks.runtime }, state: mocks.session.value }) }));
vi.mock('./setup', () => ({ readProtection: mocks.status }));
vi.mock('./passkeyUnlock', () => ({ unlockAfterPasskeySignIn: mocks.unlock }));
vi.mock('./keyApi', () => ({ keyApi: {} }));

const output = () => Uint8Array.from([5, 6, 7]);

describe('useSignInUnlock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dropSignInPrf();
    mocks.session.value = { status: 'ready' };
  });

  it('unlocks a device without the keys right after a passkey sign-in and says so', async () => {
    mocks.status.mockResolvedValue('other-device');
    mocks.unlock.mockResolvedValue({ crossSigning: {}, backup: {} });
    const bytes = output();
    holdSignInPrf('cred', bytes);
    const onUnlocked = vi.fn();
    renderHook(() => useSignInUnlock(onUnlocked));
    await waitFor(() => expect(onUnlocked).toHaveBeenCalled());
    expect(mocks.unlock).toHaveBeenCalledWith({ runtime: mocks.runtime, api: {} }, { credentialId: 'cred', output: bytes });
    expect(bytes.every((byte) => byte === 0)).toBe(true);
  });

  it('waits until encryption is ready and leaves a device that already holds the keys alone', async () => {
    mocks.session.value = { status: 'starting' };
    mocks.status.mockResolvedValue('on');
    const bytes = output();
    holdSignInPrf('cred', bytes);
    const onUnlocked = vi.fn();
    const hook = renderHook(() => useSignInUnlock(onUnlocked));
    expect(mocks.status).not.toHaveBeenCalled();
    mocks.session.value = { status: 'ready' };
    hook.rerender();
    await waitFor(() => expect(bytes.every((byte) => byte === 0)).toBe(true));
    expect(mocks.unlock).not.toHaveBeenCalled();
    expect(onUnlocked).not.toHaveBeenCalled();
  });

  it('does nothing after a sign-in without a PRF result', () => {
    renderHook(() => useSignInUnlock(vi.fn()));
    expect(mocks.status).not.toHaveBeenCalled();
  });
});
