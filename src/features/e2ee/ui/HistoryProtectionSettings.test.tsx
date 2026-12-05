import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveRecoveryVerifier, parseRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { ReauthAfterRecovery } from '../model/setup';
import { HistoryProtectionSettings } from './HistoryProtectionSettings';

const readProtection = vi.fn();
const protectHistory = vi.fn();
const replaceKey = vi.fn();
const reauth = vi.fn();
const runtimeState = { status: 'ready', userId: '@u:messenger' };
const sessionKey = {};

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});
vi.mock('../model/flag', () => ({ isE2eeEnabled: () => true }));
vi.mock('../model/runtimeLoader', () => ({
  loadE2eeSession: async () => ({ runtime: { subscribe: () => () => undefined, getState: () => runtimeState, sessionKey: () => sessionKey } }),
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

const shownKey = () => screen.getByTestId('recovery-key').textContent ?? '';

const throughReceipt = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Turn on history protection' }));
  expect(shownKey()).toMatch(/^([A-Z2-7]{4}-){12}[A-Z2-7]{4}$/);
  expect(screen.queryByRole('button', { name: 'Continue without saving' })).not.toBeInTheDocument();
  const key = shownKey();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy recovery key' })); });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  return key;
};

describe('HistoryProtectionSettings', () => {
  beforeEach(() => {
    runtimeState.status = 'ready';
    readProtection.mockReset().mockResolvedValue('off');
    protectHistory.mockReset().mockImplementation(async (_deps, _key, onStep: (step: string) => void) => {
      onStep('cross-signing');
      onStep('done');
    });
    replaceKey.mockReset().mockResolvedValue(undefined);
    reauth.mockReset().mockResolvedValue(undefined);
  });

  it('makes the key on the device, requires saving it, then replaces the recovery key and protects history', async () => {
    const onRecoveryKeyChanged = vi.fn();
    render(<HistoryProtectionSettings username="anna" onRecoveryKeyChanged={onRecoveryKeyChanged} />);
    expect(await screen.findByText(/Not set up yet/)).toBeInTheDocument();

    const key = await throughReceipt();
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'pass-word' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));

    expect(await screen.findByText('History protection is on.')).toBeInTheDocument();
    const parsed = parseRecoveryKey(key);
    expect(parsed?.kind).toBe('device');
    const verifier = await deriveRecoveryVerifier((parsed as { key: Uint8Array<ArrayBuffer> }).key);
    expect(replaceKey).toHaveBeenCalledWith({ password: 'pass-word', code: undefined }, verifier);
    expect(onRecoveryKeyChanged).toHaveBeenCalledTimes(1);
    expect(protectHistory).toHaveBeenCalledTimes(1);
    const [deps] = protectHistory.mock.calls[0] as [{ reauth: () => Promise<void> }];
    await deps.reauth();
    expect(reauth).toHaveBeenCalledWith(verifier, undefined);
  });

  it('keeps the new key and offers to try again when a setup step fails', async () => {
    protectHistory.mockRejectedValueOnce(new Error('offline'));
    render(<HistoryProtectionSettings username="anna" />);
    await throughReceipt();
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'pass-word' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));

    expect(await screen.findByText('History protection could not be turned on. Try again.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('History protection is on.')).toBeInTheDocument();
    expect(replaceKey).toHaveBeenCalledTimes(1);
    expect(protectHistory).toHaveBeenCalledTimes(2);
  });

  it('shows a wrong password next to the form and does not start the setup', async () => {
    replaceKey.mockRejectedValueOnce({ status: 400, problem: { status: 400, code: 'invalid_credentials' } });
    render(<HistoryProtectionSettings username="anna" />);
    await throughReceipt();
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));

    expect(await screen.findByText('Check your password and try again.')).toBeInTheDocument();
    expect(protectHistory).not.toHaveBeenCalled();
  });

  it('sends the password once when Turn on is clicked twice', async () => {
    let finish = () => undefined as void;
    replaceKey.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<HistoryProtectionSettings username="anna" />);
    await throughReceipt();
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'pass-word' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Turn on' })).toBeDisabled());
    await act(async () => { finish(); });
    expect(await screen.findByText('History protection is on.')).toBeInTheDocument();
    expect(replaceKey).toHaveBeenCalledTimes(1);
    expect(protectHistory).toHaveBeenCalledTimes(1);
  });

  it('explains the 24-hour wait when replacing the recovery key is refused after a recovery', async () => {
    replaceKey.mockRejectedValueOnce({ status: 409, problem: { status: 409, code: 'conflict' } });
    render(<HistoryProtectionSettings username="anna" />);
    await throughReceipt();
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'pass-word' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));

    expect(await screen.findByText(/24 hours after an account recovery/)).toBeInTheDocument();
    expect(protectHistory).not.toHaveBeenCalled();
  });

  it('cancels a pending re-auth when the settings close, so the setup does not hang', async () => {
    reauth.mockImplementation(() => new Promise<void>(() => undefined));
    let pending: Promise<void> | undefined;
    protectHistory.mockImplementationOnce((deps: { reauth: () => Promise<void> }) => {
      pending = deps.reauth();
      return pending;
    });
    const { unmount } = render(<HistoryProtectionSettings username="anna" />);
    await throughReceipt();
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'pass-word' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(reauth).toHaveBeenCalled());

    unmount();

    await expect(pending).rejects.toThrow('closed during the setup');
  });

  it('explains the 24-hour wait after an account recovery', async () => {
    protectHistory.mockRejectedValueOnce(new ReauthAfterRecovery());
    render(<HistoryProtectionSettings username="anna" />);
    await throughReceipt();
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'pass-word' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));

    expect(await screen.findByText(/24 hours after an account recovery/)).toBeInTheDocument();
  });

  it('tells the user when the server or another tab holds things up', async () => {
    runtimeState.status = 'unavailable';
    const { unmount } = render(<HistoryProtectionSettings username="anna" />);
    expect(await screen.findByText('Not available on this server yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn on history protection' })).not.toBeInTheDocument();
    unmount();

    runtimeState.status = 'ready';
    readProtection.mockResolvedValue('on');
    render(<HistoryProtectionSettings username="anna" />);
    await waitFor(() => expect(screen.getByText(/History protected\./)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Set up again on this device' })).toBeInTheDocument();
  });
});
