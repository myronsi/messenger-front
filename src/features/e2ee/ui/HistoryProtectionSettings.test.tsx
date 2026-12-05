import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey, deriveRecoveryVerifier, formatRecoveryKey, parseRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { ReauthAfterRecovery } from '../model/setup';
import { PreviousKeyMismatch } from '../model/storedSecrets';
import { HistoryProtectionSettings } from './HistoryProtectionSettings';

const [readProtection, protectHistory] = [vi.fn(), vi.fn()];
const replaceKey = vi.fn();
const reauth = vi.fn();
const restore = vi.fn();
const accountData = new Map<string, Record<string, unknown>>();
const runtimeState = { status: 'ready', userId: '@u:messenger' };
const MARKER = 'e2ee-setup-pending:42';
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
  protectHistory: (...args: unknown[]) => protectHistory(...args), wouldReplaceBackup: async () => false,
}));
vi.mock('../model/accountApi', () => ({
  replaceWithDeviceRecoveryKey: (...args: unknown[]) => replaceKey(...args),
  reauthWithRecoveryKey: (...args: unknown[]) => reauth(...args),
}));
vi.mock('@/shared/lib/copyText', () => ({ copyText: async () => true }));
vi.mock('@/shared/auth/session', () => ({ getAccessToken: () => 'token' }));
vi.mock('@/shared/auth/tokenClaims', () => ({ getTokenSubject: () => '42' }));
vi.mock('../model/keyApi', () => ({ keyApi: { getAccountData: async (type: string) => accountData.get(type) ?? null } }));
vi.mock('../model/storedSecrets', async (importOriginal) => ({
  ...await importOriginal<typeof import('../model/storedSecrets')>(),
  restoreStoredSecrets: (...args: unknown[]) => restore(...args),
}));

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
    localStorage.clear();
    accountData.clear();
    restore.mockReset().mockResolvedValue({});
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
    await waitFor(() => expect(replaceKey).toHaveBeenCalled());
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

  const interrupted = (storageCheck: string | null) => {
    if (storageCheck) {
      accountData.set('m.secret_storage.default_key', { key: 'old-id' });
      accountData.set('m.secret_storage.key.old-id', { iv: storageCheck });
    }
    localStorage.setItem(MARKER, JSON.stringify({ userId: '42', pendingKeyId: 'pending-id', storageCheck, startedAt: Date.now() }));
  };

  it('marks the setup before the recovery key changes and clears the mark when it is done', async () => {
    replaceKey.mockImplementationOnce(async () => { expect(JSON.parse(localStorage.getItem(MARKER)!)).toMatchObject({ userId: '42', storageCheck: null }); });
    render(<HistoryProtectionSettings username="anna" />);
    await throughReceipt();
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'pass-word' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));

    expect(await screen.findByText('History protection is on.')).toBeInTheDocument();
    expect(replaceKey).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(MARKER)).toBeNull();
  });

  it('clears the mark when the server refuses the password', async () => {
    replaceKey.mockRejectedValueOnce({ status: 400, problem: { status: 400, code: 'invalid_credentials' } });
    render(<HistoryProtectionSettings username="anna" />);
    await throughReceipt();
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));

    expect(await screen.findByText('Check your password and try again.')).toBeInTheDocument();
    expect(localStorage.getItem(MARKER)).toBeNull();
  });

  it('finishes an interrupted setup with the saved key, without a new password or key', async () => {
    interrupted(null);
    const key = createRecoveryKey();
    render(<HistoryProtectionSettings username="anna" />);
    expect(await screen.findByText(/Setup was interrupted/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));
    expect(screen.queryByLabelText('Previous recovery key (optional)')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Recovery key you saved'), { target: { value: 'ABCD-EFGH' } });
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));
    expect(await screen.findByText('Enter the full 52-character recovery key.')).toBeInTheDocument();
    expect(reauth).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Recovery key you saved'), { target: { value: formatRecoveryKey(key).toLowerCase() } });
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));

    expect(await screen.findByText('History protection is on.')).toBeInTheDocument();
    expect(reauth).toHaveBeenCalledWith(await deriveRecoveryVerifier(key), undefined);
    expect(replaceKey).not.toHaveBeenCalled();
    expect(protectHistory.mock.calls[0][3]).toBe('pending-id');
    expect([...restore.mock.calls[0].slice(2), restore.mock.invocationCallOrder[0] < protectHistory.mock.invocationCallOrder[0]]).toEqual([null, 'pending-id', true]);
    expect(localStorage.getItem(MARKER)).toBeNull();
  });

  it('moves the old secrets when the previous key is given and says when a key does not fit', async () => {
    interrupted('old-check');
    reauth.mockRejectedValueOnce({ status: 403, problem: { status: 403, code: 'forbidden' } });
    restore.mockRejectedValueOnce(new PreviousKeyMismatch());
    render(<HistoryProtectionSettings username="anna" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }));
    const fill = (previous: Uint8Array<ArrayBuffer>) => {
      fireEvent.change(screen.getByLabelText('Recovery key you saved'), { target: { value: formatRecoveryKey(createRecoveryKey()) } });
      fireEvent.change(screen.getByLabelText('Previous recovery key (optional)'), { target: { value: formatRecoveryKey(previous) } });
      fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));
    };

    fill(createRecoveryKey());
    expect(await screen.findByText(/This isn't your current recovery key/)).toBeInTheDocument();
    fill(createRecoveryKey());
    expect(await screen.findByText("This key doesn't unlock your previous history protection.")).toBeInTheDocument();
    expect(protectHistory).not.toHaveBeenCalled();
    const previous = createRecoveryKey();
    const expected = [...previous];
    let seen: number[] = [];
    restore.mockImplementationOnce(async (_deps: unknown, _key: Uint8Array, old: Uint8Array) => { seen = [...old]; return {}; });
    fill(previous);

    expect(await screen.findByText('History protection is on.')).toBeInTheDocument();
    expect(seen).toEqual(expected);
    expect(protectHistory).toHaveBeenCalledTimes(1);
  });

  it('forgets a mark when the secret storage changed since, for example after a setup on another device', async () => {
    interrupted('old-check');
    accountData.set('m.secret_storage.key.old-id', { iv: 'new-check' });
    render(<HistoryProtectionSettings username="anna" />);

    expect(await screen.findByText(/Not set up yet/)).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem(MARKER)).toBeNull());
    expect(screen.queryByRole('button', { name: 'Finish setup' })).not.toBeInTheDocument();
  });

  it('offers to start over only when the saved key is refused, and then runs a normal setup', async () => {
    interrupted(null);
    reauth.mockRejectedValueOnce({ status: 500 }).mockRejectedValueOnce({ status: 403, problem: { status: 403, code: 'forbidden' } });
    render(<HistoryProtectionSettings username="anna" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }));
    fireEvent.change(screen.getByLabelText('Recovery key you saved'), { target: { value: formatRecoveryKey(createRecoveryKey()) } });
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));
    expect(await screen.findByText(/could not be turned on/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start over' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Start over' }));

    expect(localStorage.getItem(MARKER)).toBeNull();
    expect(shownKey()).toMatch(/^([A-Z2-7]{4}-){12}[A-Z2-7]{4}$/);
    expect(protectHistory).not.toHaveBeenCalled();
  });
});
