import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PasskeyVerifyError, signInWithPasskey } from '@/shared/api/passkeys';
import { resolveSessionLimit, SessionLimitReached } from '@/shared/api/sessionLimit';
import { PasskeySignIn } from './PasskeySignIn';

vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => true,
  browserSupportsWebAuthnAutofill: () => Promise.resolve(true),
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));

vi.mock('@/shared/api/passkeys', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/api/passkeys')>()),
  signInWithPasskey: vi.fn(),
  completeSignIn: vi.fn(async () => 'anna.k'),
}));

vi.mock('@/shared/api/sessionLimit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/api/sessionLimit')>()),
  resolveSessionLimit: vi.fn(),
}));

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations }) };
});

const signIn = vi.mocked(signInWithPasskey);
const pending = () => new Promise<string>(() => {});
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const failedText = 'Passkey sign-in failed or was cancelled. You can use your password.';

describe('PasskeySignIn autofill', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    signIn.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('re-arms the autofill request before the server challenge expires', async () => {
    signIn.mockImplementation(pending);
    render(<PasskeySignIn username="" onSignedIn={() => {}} />);
    await flush();
    expect(signIn).toHaveBeenCalledTimes(1);
    const firstSignal = signIn.mock.calls[0][2];
    await act(async () => { vi.advanceTimersByTime(4 * 60 * 1000); });
    await flush();
    expect(firstSignal?.aborted).toBe(true);
    expect(signIn).toHaveBeenCalledTimes(2);
    expect(signIn).toHaveBeenLastCalledWith('', true, expect.any(AbortSignal));
  });

  it('shows the error and re-arms autofill when the picked passkey is rejected', async () => {
    signIn.mockRejectedValueOnce(new PasskeyVerifyError()).mockImplementation(pending);
    render(<PasskeySignIn username="" onSignedIn={() => {}} />);
    await flush();
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(failedText);
    expect(signIn).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the options request fails', new Error('Passkey sign-in is unavailable. Use your password or try again.')],
    ['the ceremony is cancelled', new DOMException('Cancelled', 'AbortError')],
  ])('stays quiet and does not loop when %s', async (_case, failure) => {
    signIn.mockRejectedValue(failure);
    render(<PasskeySignIn username="" onSignedIn={() => {}} />);
    await flush();
    await flush();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(signIn).toHaveBeenCalledTimes(1);
  });

  it('keeps an autofill sign-in alive while the session-limit dialog is open past the re-arm time', async () => {
    const sessions = [{ id: 's1', device: null, created_at: '2026-12-01T00:00:00Z', last_used_at: '2026-12-01T00:00:00Z', is_current: false, location: null }];
    signIn.mockRejectedValueOnce(new SessionLimitReached({ pendingLogin: 'p1', expiresAt: Date.now() + 300_000, sessions })).mockImplementation(pending);
    vi.mocked(resolveSessionLimit).mockResolvedValue({ access_token: 'token' } as Awaited<ReturnType<typeof resolveSessionLimit>>);
    const onSignedIn = vi.fn();
    render(<PasskeySignIn username="" onSignedIn={onSignedIn} />);
    await flush();
    await flush();
    expect(screen.getByRole('heading', { name: 'Sign out one session to continue' })).toBeInTheDocument();

    await act(async () => { vi.advanceTimersByTime(4 * 60 * 1000); });
    await flush();
    expect(signIn).toHaveBeenCalledTimes(1);

    act(() => { screen.getByRole('radio').click(); });
    act(() => { screen.getByRole('button', { name: 'Sign out and continue' }).click(); });
    await flush();
    await flush();
    await flush();
    expect(onSignedIn).toHaveBeenCalledWith('anna.k');
  });

  it('signs in with the user returned by autofill', async () => {
    const onSignedIn = vi.fn();
    signIn.mockResolvedValueOnce('anna.k');
    render(<PasskeySignIn username="" onSignedIn={onSignedIn} />);
    await flush();
    await flush();
    expect(onSignedIn).toHaveBeenCalledWith('anna.k');
  });
});

describe('PasskeySignIn session limit', () => {
  beforeEach(() => signIn.mockReset());

  it('opens the session-limit dialog and shows no passkey error when it is cancelled', async () => {
    const sessions = [{ id: 's1', device: null, created_at: '2026-12-01T00:00:00Z', last_used_at: '2026-12-01T00:00:00Z', is_current: false, location: null }];
    signIn.mockImplementationOnce(pending).mockRejectedValueOnce(new SessionLimitReached({ pendingLogin: 'p1', expiresAt: Date.now() + 300_000, sessions }));
    const onSignedIn = vi.fn();
    render(<PasskeySignIn username="anna" onSignedIn={onSignedIn} />);
    await flush();

    act(() => { screen.getByRole('button', { name: 'Sign in with a passkey' }).click(); });

    expect(await screen.findByRole('heading', { name: 'Sign out one session to continue' })).toBeInTheDocument();
    act(() => { screen.getByRole('button', { name: 'Cancel' }).click(); });
    await flush();
    expect(screen.queryByText(failedText)).not.toBeInTheDocument();
    expect(onSignedIn).not.toHaveBeenCalled();
  });
});
