import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey, deriveRecoveryVerifier } from '@/shared/auth/deviceRecoveryKey';
import { TwoFactorCancelled } from '@/shared/ui/useTwoFactorConfirm';
import { runProtectionSetup } from './protectionSetup';
import { StrongFactorTooNew } from './setup';

const [replaceKey, reauth, protectHistory, markStarted, clearMarker] = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];

vi.mock('./accountApi', () => ({
  replaceWithDeviceRecoveryKey: (...args: unknown[]) => replaceKey(...args),
  reauthWithRecoveryKey: (...args: unknown[]) => reauth(...args),
}));
vi.mock('./setup', async (importOriginal) => ({
  ...await importOriginal<typeof import('./setup')>(),
  isSetupRunning: () => false,
  protectHistory: (...args: unknown[]) => protectHistory(...args),
}));
vi.mock('./interruptedSetup', async (importOriginal) => ({
  ...await importOriginal<typeof import('./interruptedSetup')>(),
  markSetupStarted: (...args: unknown[]) => markStarted(...args),
}));
vi.mock('./setupMarker', () => ({ clearSetupMarker: (...args: unknown[]) => clearMarker(...args) }));
vi.mock('./keyApi', () => ({ keyApi: {} }));

const problem = (status: number, code: string) => ({ status, problem: { status, code } });
const setup = (confirm = async <T,>(run: (code?: string) => Promise<T>) => run()) => ({
  runtime: { use: vi.fn(), sessionKey: () => ({}) }, userId: '42', confirm, pendingKeyId: 'pending', onStep: vi.fn(),
});

describe('runProtectionSetup', () => {
  beforeEach(() => {
    [replaceKey, reauth, protectHistory, markStarted, clearMarker].forEach((mock) => mock.mockReset());
    replaceKey.mockResolvedValue(undefined);
    protectHistory.mockResolvedValue(undefined);
  });

  it('replaces the recovery key without a password, then protects the history with the same key', async () => {
    const key = createRecoveryKey();
    const verifier = await deriveRecoveryVerifier(key);
    const onRecoveryKeyChanged = vi.fn();
    await expect(runProtectionSetup({ ...setup(), onRecoveryKeyChanged }, key, false)).resolves.toEqual({ ok: true });
    expect(markStarted).toHaveBeenCalledWith({}, '42', 'pending');
    expect(replaceKey).toHaveBeenCalledWith({ password: undefined, code: undefined }, verifier);
    expect(onRecoveryKeyChanged).toHaveBeenCalledTimes(1);
    expect(protectHistory.mock.calls[0][1]).toBe(key);
    expect(clearMarker).toHaveBeenCalledWith('42');
  });

  it('asks for the password when the server refuses a change without one', async () => {
    replaceKey.mockRejectedValueOnce(problem(403, 'invalid_credentials'));
    await expect(runProtectionSetup(setup(), createRecoveryKey(), false))
      .resolves.toEqual({ ok: false, failure: 'password-needed', registered: false });
    expect(clearMarker).toHaveBeenCalledWith('42');
    expect(protectHistory).not.toHaveBeenCalled();
  });

  it('tells a wrong password apart from a missing one', async () => {
    replaceKey.mockRejectedValueOnce(problem(400, 'invalid_credentials'));
    await expect(runProtectionSetup(setup(), createRecoveryKey(), false, 'wrong'))
      .resolves.toEqual({ ok: false, failure: 'wrong-password', registered: false });
  });

  it('stops quietly when the two-factor prompt is cancelled', async () => {
    const confirm = async () => { throw new TwoFactorCancelled(); };
    await expect(runProtectionSetup(setup(confirm), createRecoveryKey(), false))
      .resolves.toEqual({ ok: false, failure: 'cancelled', registered: false });
    expect(protectHistory).not.toHaveBeenCalled();
  });

  it('keeps the setup mark when the reset waits for a 24-hour-old factor, so it can be finished later (L136)', async () => {
    protectHistory.mockRejectedValueOnce(new StrongFactorTooNew());
    await expect(runProtectionSetup(setup(), createRecoveryKey(), false))
      .resolves.toEqual({ ok: false, failure: 'strong-factor-too-new', registered: true });
    expect(clearMarker).not.toHaveBeenCalled();
  });

  it('keeps the replaced key when a later step fails, so a retry skips the replacement', async () => {
    protectHistory.mockRejectedValueOnce(new Error('offline'));
    await expect(runProtectionSetup(setup(), createRecoveryKey(), false))
      .resolves.toEqual({ ok: false, failure: 'failed', registered: true });
    await expect(runProtectionSetup(setup(), createRecoveryKey(), true)).resolves.toEqual({ ok: true });
    expect(replaceKey).toHaveBeenCalledTimes(1);
  });
});
