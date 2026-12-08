import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '@/shared/api/problem';
import { StrongFactorTooNew } from '../model/setup';
import { HistoryProtectionSettings } from './HistoryProtectionSettings';

const [readProtection, protectHistory, replaceKey, reauth] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
const runtimeState = { status: 'ready', userId: '@u:messenger' };
const sessionKey = {};

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});
vi.mock('@/shared/lib/e2eeFlag', () => ({ isE2eeEnabled: () => true }));
vi.mock('../model/runtimeLoader', () => ({
  loadE2eeSession: async () => ({
    runtime: { subscribe: () => () => undefined, subscribeKeys: () => () => undefined, getState: () => runtimeState, sessionKey: () => sessionKey } }),
}));
vi.mock('../model/setup', async (importOriginal) => ({
  ...await importOriginal<typeof import('../model/setup')>(),
  readProtection: (...args: unknown[]) => readProtection(...args),
  protectHistory: (...args: unknown[]) => protectHistory(...args),
}));
vi.mock('../model/accountApi', () => ({
  replaceWithDeviceRecoveryKey: (...args: unknown[]) => replaceKey(...args),
  reauthWithRecoveryKey: (...args: unknown[]) => reauth(...args),
}));
vi.mock('@/shared/lib/copyText', () => ({ copyText: async () => true }));
vi.mock('@/shared/auth/session', () => ({ getAccessToken: () => 'token' }));
vi.mock('@/shared/auth/tokenClaims', () => ({ getTokenSubject: () => '42' }));
vi.mock('../model/keyApi', () => ({ keyApi: { getAccountData: async () => null } }));

const setUpAgain = async () => {
  render(<HistoryProtectionSettings username="anna" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Set up again on this device' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy recovery key' })); });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'pass-word' } });
  fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
};

describe('history protection reset that needs a strong re-auth (L136)', () => {
  beforeEach(() => {
    runtimeState.status = 'ready';
    localStorage.clear();
    [readProtection, protectHistory, replaceKey, reauth].forEach((mock) => mock.mockReset());
    readProtection.mockResolvedValue('on');
    replaceKey.mockResolvedValue(undefined);
  });

  it('asks for the two-factor code when the reset needs a strong grant, then goes on with it', async () => {
    reauth.mockRejectedValueOnce(new ApiProblem(401, { status: 401, code: 'two_factor_required' }))
      .mockResolvedValueOnce({ expires_in: 300, strong: true });
    protectHistory.mockImplementationOnce(async (deps: { reauth: () => Promise<{ strong: boolean }> }, _key, onStep: (step: string) => void) => {
      onStep('cross-signing');
      expect(await deps.reauth()).toEqual({ expires_in: 300, strong: true });
      onStep('done');
    });
    await setUpAgain();

    fireEvent.change(await screen.findByLabelText('Authenticator code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText('History protection is on.')).toBeInTheDocument();
    expect(reauth).toHaveBeenLastCalledWith(expect.any(String), '123456');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('explains why the reset waits when no factor is 24 hours old, instead of a generic error', async () => {
    protectHistory.mockRejectedValueOnce(new StrongFactorTooNew());
    await setUpAgain();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/two-factor code or your recovery key, not only the password/);
    expect(alert).toHaveTextContent(/turn it on in Security & devices now/);
    expect(alert).toHaveTextContent(/After 24 hours, come back and finish the setup/);
    expect(screen.queryByText(/could not be turned on/)).not.toBeInTheDocument();
  });

  it('shows the same explanation when the server answers strong_reauth_required directly', async () => {
    protectHistory.mockRejectedValueOnce(new ApiProblem(403, { status: 403, code: 'strong_reauth_required' }));
    await setUpAgain();

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/counts only 24 hours after it was set up/));
  });
});
