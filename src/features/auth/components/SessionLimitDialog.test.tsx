import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiProblem } from '@/shared/api/problem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoginComponent from '../LoginComponent';
import { samples } from '@/test/samples';
import { holdSignInPrf, takeSignInPrf } from '@/shared/auth/historyUnlockPrf';
import { SessionLimitDialog } from './SessionLimitDialog';

const resolve = vi.fn();
const login = vi.fn();
const setAccessToken = vi.fn();

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});
vi.mock('@/shared/api/sessionLimit', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/api/sessionLimit')>(),
  resolveSessionLimit: (...args: unknown[]) => resolve(...args),
}));
vi.mock('@/shared/auth/session', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/auth/session')>(),
  setAccessToken: (token: string) => setAccessToken(token),
}));
vi.mock('../api/authApi', () => ({
  useLoginMutation: () => [login, { isLoading: false }],
  useLoginTwoFactorMutation: () => [vi.fn()],
}));

const sessions = [
  { id: 'aaaaaaaa-0000-4000-8000-000000000001', device: 'Mozilla/5.0 (Windows NT 10.0) Firefox/140.0', created_at: '2026-11-01T10:00:00Z',
    last_used_at: '2026-12-04T10:00:00Z', is_current: false, location: { city: 'Berlin', country_code: 'DE', country: 'Germany' } },
  { id: 'aaaaaaaa-0000-4000-8000-000000000002', device: null, created_at: '2026-11-02T10:00:00Z',
    last_used_at: '2026-12-03T10:00:00Z', is_current: false, location: null },
];
const limitProblem = { status: 409, data: { status: 409, code: 'session_limit_reached', pending_login: 'pending-1', expires_in: 300, sessions } };

const signIn = () => {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'alex_m' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: samples.login } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
};

describe('session limit at sign-in', () => {
  beforeEach(() => {
    resolve.mockReset();
    setAccessToken.mockReset();
    login.mockReset().mockReturnValue({ unwrap: () => Promise.reject(limitProblem) });
  });

  it('lists the active sessions, signs out the chosen one and finishes the sign-in', async () => {
    resolve.mockResolvedValue({ access_token: 'token-2' });
    const onLoginSuccess = vi.fn();
    render(<LoginComponent onLoginSuccess={onLoginSuccess} onRegisterClick={() => {}} onRecoverClick={() => {}} />);
    signIn();

    expect(await screen.findByRole('heading', { name: 'Sign out one session to continue' })).toBeInTheDocument();
    expect(screen.getByText(/signed in on 2 devices, and this account has reached its device limit/)).toBeInTheDocument();
    expect(screen.getByText('Unknown device')).toBeInTheDocument();
    expect(screen.getByText(/Unknown place/)).toBeInTheDocument();
    const go = screen.getByRole('button', { name: 'Sign out and continue' });
    expect(go).toBeDisabled();

    fireEvent.click(screen.getAllByRole('radio')[0]);
    fireEvent.click(go);

    await waitFor(() => expect(onLoginSuccess).toHaveBeenCalledWith('alex_m'));
    expect(resolve).toHaveBeenCalledWith('pending-1', sessions[0].id);
    expect(setAccessToken).toHaveBeenCalledWith('token-2');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('goes back to the sign-in form without an error when cancelled, and wipes a held passkey result (L139)', async () => {
    const onLoginSuccess = vi.fn();
    const prf = new Uint8Array(32).fill(9);
    render(<LoginComponent onLoginSuccess={onLoginSuccess} onRegisterClick={() => {}} onRecoverClick={() => {}} />);
    signIn();
    holdSignInPrf('cred', prf);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(prf.every((byte) => byte === 0)).toBe(true);
    expect(takeSignInPrf()).toBeNull();

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Sign out one session to continue' })).not.toBeInTheDocument());
    expect(onLoginSuccess).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('switches to the new pending sign-in and leaves the signed-out session off the list', async () => {
    const onResolved = vi.fn();
    const again = { status: 409, code: 'session_limit_reached', pending_login: 'pending-2', expires_in: 300, sessions };
    resolve.mockRejectedValueOnce(new ApiProblem(409, again)).mockResolvedValueOnce({ access_token: 'token-3' });
    render(<SessionLimitDialog limit={{ pendingLogin: 'pending-1', expiresAt: 10_000, sessions }} onResolved={onResolved} onCancel={vi.fn()}
      now={() => 2_000} />);
    fireEvent.click(screen.getAllByRole('radio')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out and continue' }));

    expect(await screen.findByText("That session is signed out. You're still over the limit, so choose one more.")).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Sign out and continue' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio'));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out and continue' }));

    await waitFor(() => expect(onResolved).toHaveBeenCalledWith({ access_token: 'token-3' }));
    expect(resolve).toHaveBeenLastCalledWith('pending-2', sessions[1].id);
  });

  it('says the sign-in expired when the pending sign-in is too old or gone', async () => {
    const limit = { pendingLogin: 'pending-1', expiresAt: 1_000, sessions };
    const { rerender } = render(<SessionLimitDialog limit={limit} onResolved={vi.fn()} onCancel={vi.fn()} now={() => 2_000} />);
    fireEvent.click(screen.getAllByRole('radio')[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out and continue' }));
    expect(await screen.findByText('This sign-in took too long. Sign in again.')).toBeInTheDocument();
    expect(resolve).not.toHaveBeenCalled();

    resolve.mockRejectedValue({ status: 410, problem: { status: 410, code: 'gone' } });
    rerender(<SessionLimitDialog limit={{ ...limit, expiresAt: 10_000 }} onResolved={vi.fn()} onCancel={vi.fn()} now={() => 2_000} />);
    fireEvent.click(screen.getAllByRole('radio')[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out and continue' }));
    expect(await screen.findByText('This sign-in took too long. Sign in again.')).toBeInTheDocument();
    expect(resolve).toHaveBeenCalledWith('pending-1', sessions[1].id);
  });
});
