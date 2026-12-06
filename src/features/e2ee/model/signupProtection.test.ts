import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveRecoveryVerifier } from '@/shared/auth/deviceRecoveryKey';
import { HISTORY_UNLOCK_PRF_SALT } from '@/shared/auth/historyUnlockPrf';
import type { RuntimeState } from './cryptoRuntime';
import { enrollCreatedPasskey, enrollPasskeyUnlock } from './passkeyUnlock';
import { protectHistory } from './setup';
import { readSetupMarker } from './setupMarker';
import { createSignupProtection, whenRuntimeReady, type SignupProtectionDeps } from './signupProtection';

vi.mock('./setup', async (importOriginal) => ({ ...await importOriginal<typeof import('./setup')>(), protectHistory: vi.fn() }));
vi.mock('./passkeyUnlock', async (importOriginal) => ({
  ...await importOriginal<typeof import('./passkeyUnlock')>(), enrollCreatedPasskey: vi.fn(), enrollPasskeyUnlock: vi.fn(),
}));
vi.mock('./runtimeLoader', () => ({ loadE2eeSession: vi.fn() }));

const encode = (claims: object) => btoa(JSON.stringify(claims)).replace(/=+$/, '');
const token = `${encode({ alg: 'none' })}.${encode({ sub: '42', sid: 'session-1' })}.sig`;

const fakeRuntime = (final: RuntimeState['status'] = 'ready') => {
  let state: RuntimeState = { status: 'idle', userId: null };
  const listeners = new Set<() => void>();
  return {
    start: vi.fn(() => {
      state = { status: 'waiting', userId: null };
      queueMicrotask(() => {
        state = { status: final, userId: final === 'ready' ? '@42:server' : null };
        listeners.forEach((listener) => listener());
      });
    }),
    getState: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    use: vi.fn(),
    sessionKey: () => ({}),
  };
};

const depsWith = (runtime = fakeRuntime()) => ({
  loadRuntime: vi.fn(async () => runtime),
  api: { send: vi.fn(), putAccountData: vi.fn(), createBackup: vi.fn(), getAccountData: vi.fn(async () => null), getBackup: vi.fn() },
  reauth: vi.fn(async () => undefined),
  accessToken: () => token,
  readyTimeoutMs: 1_000,
}) satisfies SignupProtectionDeps;

const key = () => new Uint8Array(32).fill(5);

beforeEach(() => {
  localStorage.clear();
  vi.mocked(protectHistory).mockReset().mockResolvedValue(undefined);
  vi.mocked(enrollCreatedPasskey).mockReset().mockResolvedValue('passkey_1');
  vi.mocked(enrollPasskeyUnlock).mockReset().mockResolvedValue('passkey_1');
});

afterEach(() => vi.useRealTimers());

describe('history protection at sign-up', () => {
  it('starts the crypto worker for the new session and sets up with the key, reauthing by its verifier', async () => {
    const runtime = fakeRuntime();
    const deps = depsWith(runtime);
    const given = key();
    vi.mocked(protectHistory).mockImplementation(async (setup, recoveryKey) => {
      expect(recoveryKey).toEqual(key());
      expect(readSetupMarker('42')).toMatchObject({ userId: '42', storageCheck: null });
      await setup.reauth();
    });
    await expect(createSignupProtection(deps).start(given)).resolves.toBe(true);
    expect(given).toEqual(key());
    expect(runtime.start).toHaveBeenCalledWith('session-1');
    expect(deps.reauth).toHaveBeenCalledWith(await deriveRecoveryVerifier(key()));
    const [, used, , pendingKeyId] = vi.mocked(protectHistory).mock.calls[0];
    expect(used.every((byte) => byte === 0)).toBe(true);
    expect(pendingKeyId).toMatch(/\S/);
    expect(readSetupMarker('42')).toBeNull();
  });

  it('keeps the setup marker for Finish setup when the setup fails', async () => {
    vi.mocked(protectHistory).mockRejectedValue(new Error('network'));
    await expect(createSignupProtection(depsWith()).start(key())).resolves.toBe(false);
    expect(readSetupMarker('42')).toMatchObject({ userId: '42' });
  });

  it('gives up when the crypto worker cannot start', async () => {
    await expect(createSignupProtection(depsWith(fakeRuntime('unavailable'))).start(key())).resolves.toBe(false);
    expect(protectHistory).not.toHaveBeenCalled();
    expect(readSetupMarker('42')).toMatchObject({ userId: '42' });
  });

  it('waits for the runtime only so long', async () => {
    vi.useFakeTimers();
    const runtime = { getState: () => ({ status: 'retrying', userId: null }) as RuntimeState, subscribe: () => () => undefined };
    const ready = whenRuntimeReady(runtime, 500);
    vi.advanceTimersByTime(500);
    await expect(ready).rejects.toThrow();
  });

  it('adds a passkey from the creation ceremony once the setup is done', async () => {
    const runtime = fakeRuntime();
    const deps = depsWith(runtime);
    const protection = createSignupProtection(deps);
    void protection.start(key());
    const salt = protection.passkeySalt();
    const output = new Uint8Array(32).fill(3);
    await expect(protection.addPasskey({ credentialId: 'cred-1', salt, prfEnabled: true, output })).resolves.toBe(true);
    expect(enrollCreatedPasskey).toHaveBeenCalledWith(expect.objectContaining({ runtime, api: deps.api }), 'cred-1', salt, expect.any(Uint8Array));
    expect(enrollPasskeyUnlock).not.toHaveBeenCalled();
    expect(output.every((byte) => byte === 0)).toBe(true);
    expect([...salt]).toEqual([...HISTORY_UNLOCK_PRF_SALT]);
  });

  it('asks the passkey once more when the creation gave no PRF result', async () => {
    const protection = createSignupProtection(depsWith());
    void protection.start(key());
    await expect(protection.addPasskey({ credentialId: 'cred-1', salt: protection.passkeySalt(), prfEnabled: true, output: null })).resolves.toBe(true);
    expect(enrollPasskeyUnlock).toHaveBeenCalledWith(expect.anything(), ['cred-1']);
  });

  it('adds nothing for a passkey without PRF or after a failed setup', async () => {
    const protection = createSignupProtection(depsWith());
    void protection.start(key());
    await expect(protection.addPasskey({ credentialId: 'cred-1', salt: protection.passkeySalt(), prfEnabled: false, output: null })).resolves.toBe(false);
    vi.mocked(protectHistory).mockRejectedValue(new Error('network'));
    void protection.start(key());
    await expect(protection.addPasskey({ credentialId: 'cred-1', salt: protection.passkeySalt(), prfEnabled: true, output: new Uint8Array(32) })).resolves.toBe(false);
    expect(enrollCreatedPasskey).not.toHaveBeenCalled();
    expect(enrollPasskeyUnlock).not.toHaveBeenCalled();
  });
});
