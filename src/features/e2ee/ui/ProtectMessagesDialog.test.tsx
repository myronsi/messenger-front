import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveRecoveryVerifier, parseRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { askForSetup, getSetupPrompt, resetSetupPrompt, SETUP_GRACE_MS } from '@/shared/lib/e2eeSetupPrompt';
import { ProtectMessagesDialog } from './ProtectMessagesDialog';

const [protectHistory, replaceKey, reauth] = [vi.fn(), vi.fn(), vi.fn()];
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
  protectHistory: (...args: unknown[]) => protectHistory(...args),
}));
vi.mock('../model/accountApi', () => ({
  replaceWithDeviceRecoveryKey: (...args: unknown[]) => replaceKey(...args),
  reauthWithRecoveryKey: (...args: unknown[]) => reauth(...args),
}));
vi.mock('./PasskeyUnlockSettings', () => ({ PasskeyUnlockSettings: () => <p>passkey unlock</p> }));
vi.mock('@/shared/lib/copyText', () => ({ copyText: async () => true }));
vi.mock('@/shared/auth/session', () => ({ getAccessToken: () => 'token' }));
vi.mock('@/shared/auth/tokenClaims', () => ({ getTokenSubject: () => '42' }));
vi.mock('../model/keyApi', () => ({ keyApi: { getAccountData: async () => null } }));

const saveKey = async () => {
  const key = (await screen.findByTestId('recovery-key')).textContent ?? '';
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy recovery key' })); });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  return key;
};

const verifierOf = async (shown: string) => deriveRecoveryVerifier((parseRecoveryKey(shown) as { key: Uint8Array<ArrayBuffer> }).key);

describe('ProtectMessagesDialog', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSetupPrompt();
    protectHistory.mockReset().mockResolvedValue(undefined);
    replaceKey.mockReset().mockResolvedValue(undefined);
    reauth.mockReset().mockResolvedValue(undefined);
  });

  it('right after sign-in replaces the old recovery key without a password and protects the history', async () => {
    askForSetup(Date.now());
    render(<ProtectMessagesDialog />);
    expect(await screen.findByText(/It replaces your old recovery key/)).toBeInTheDocument();
    expect(screen.getByText(/You can do this later until/)).toBeInTheDocument();
    const shown = await saveKey();

    expect(await screen.findByText(/Your messages are protected/)).toBeInTheDocument();
    expect(replaceKey).toHaveBeenCalledWith({ password: undefined, code: undefined }, await verifierOf(shown));
    expect(protectHistory).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(getSetupPrompt().open).toBe(false);
  });

  it('asks for the password once when the session has no sign-in grant', async () => {
    replaceKey.mockRejectedValueOnce({ status: 403, problem: { status: 403, code: 'invalid_credentials' } });
    askForSetup(Date.now());
    render(<ProtectMessagesDialog />);
    const shown = await saveKey();

    fireEvent.change(await screen.findByLabelText('Current password'), { target: { value: 'pass-word' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));

    expect(await screen.findByText(/Your messages are protected/)).toBeInTheDocument();
    expect(replaceKey).toHaveBeenLastCalledWith({ password: 'pass-word', code: undefined }, await verifierOf(shown));
  });

  it('lets the user put it off for now, which keeps the banner', async () => {
    askForSetup(Date.now());
    render(<ProtectMessagesDialog />);
    fireEvent.click(await screen.findByRole('button', { name: 'Later' }));
    expect(getSetupPrompt()).toMatchObject({ asked: true, open: false });
    expect(replaceKey).not.toHaveBeenCalled();
  });

  it('after seven days offers no "Later", only reading', async () => {
    askForSetup(Date.now() - SETUP_GRACE_MS - 1000);
    render(<ProtectMessagesDialog />);
    expect(await screen.findByText(/to send messages again/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Later' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Only read for now' }));
    expect(getSetupPrompt().open).toBe(false);
  });
});
