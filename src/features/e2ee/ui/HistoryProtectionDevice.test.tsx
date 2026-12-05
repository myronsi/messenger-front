import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey, formatRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { RecoveryKeyOpensNothing } from '../model/unlockDevice';
import { FinishSetup } from './FinishSetup';
import { HistoryProtectionSettings } from './HistoryProtectionSettings';

const readProtection = vi.fn();
const protectHistory = vi.fn();
const wouldReplaceBackup = vi.fn();
const unlock = vi.fn();
const verifyThisDevice = vi.fn();
const runtimeState = { status: 'ready', userId: '@u:messenger' };
const runtime = { subscribe: () => () => undefined, subscribeKeys: () => () => undefined, getState: () => runtimeState, sessionKey: () => ({}) };

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});
vi.mock('@/shared/lib/e2eeFlag', () => ({ isE2eeEnabled: () => true }));
vi.mock('../model/runtimeLoader', () => ({
  loadE2eeSession: async () => ({ runtime, verificationFlow: { verifyThisDevice: () => verifyThisDevice() } }),
}));
vi.mock('../model/setup', async (importOriginal) => ({
  ...await importOriginal<typeof import('../model/setup')>(),
  readProtection: (...args: unknown[]) => readProtection(...args),
  protectHistory: (...args: unknown[]) => protectHistory(...args),
  wouldReplaceBackup: (...args: unknown[]) => wouldReplaceBackup(...args),
}));
vi.mock('../model/unlockDevice', async (importOriginal) => ({
  ...await importOriginal<typeof import('../model/unlockDevice')>(),
  unlockWithRecoveryKey: (...args: unknown[]) => unlock(...args),
}));
vi.mock('../model/accountApi', () => ({ replaceWithDeviceRecoveryKey: vi.fn(), reauthWithRecoveryKey: async () => undefined }));
vi.mock('../model/storedSecrets', async (importOriginal) => ({
  ...await importOriginal<typeof import('../model/storedSecrets')>(),
  restoreStoredSecrets: async () => ({}),
}));
vi.mock('@/shared/auth/session', () => ({ getAccessToken: () => 'token' }));
vi.mock('@/shared/auth/tokenClaims', () => ({ getTokenSubject: () => '42' }));
vi.mock('../model/keyApi', () => ({ keyApi: { getAccountData: async () => null } }));

describe('history protection on a device set up elsewhere', () => {
  beforeEach(() => {
    readProtection.mockReset().mockResolvedValue('other-device');
    protectHistory.mockReset().mockResolvedValue(undefined);
    wouldReplaceBackup.mockReset().mockResolvedValue(false);
    unlock.mockReset().mockResolvedValue({ backup: {} });
    verifyThisDevice.mockReset().mockResolvedValue('@u:messenger|flow');
  });

  it('asks another device to verify this one and says when the request fails', async () => {
    render(<HistoryProtectionSettings username="anna" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Verify with another device' }));
    await waitFor(() => expect(verifyThisDevice).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    verifyThisDevice.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Verify with another device' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The request could not be sent. Try again.');
  });

  it('unlocks with the recovery key and refuses a key that opens nothing', async () => {
    render(<HistoryProtectionSettings username="anna" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Use recovery key' }));
    const field = screen.getByLabelText('Recovery key');

    fireEvent.change(field, { target: { value: 'not a key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the full 52-character recovery key.');
    expect(unlock).not.toHaveBeenCalled();

    unlock.mockRejectedValueOnce(new RecoveryKeyOpensNothing());
    fireEvent.change(field, { target: { value: formatRecoveryKey(createRecoveryKey()) } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("This recovery key doesn't open your history protection.");

    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByText('This device can now read your protected history.')).toBeInTheDocument();
    expect(unlock).toHaveBeenCalledTimes(2);
  });

  it('warns before setting up again replaces the keys of the other device', async () => {
    render(<HistoryProtectionSettings username="anna" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Set up again on this device' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/new key backup/);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('button', { name: 'Use recovery key' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Set up again on this device' }));
    fireEvent.click(screen.getByRole('button', { name: 'Set up again anyway' }));
    expect(screen.getByTestId('recovery-key')).toBeInTheDocument();
  });
});

describe('finishing an interrupted setup', () => {
  const marker = { userId: '42', pendingKeyId: 'pending-id', storageCheck: null, startedAt: Date.now() };

  beforeEach(() => {
    protectHistory.mockReset().mockResolvedValue(undefined);
    wouldReplaceBackup.mockReset().mockResolvedValue(true);
  });

  it('asks before it replaces a key backup that no key here opens', async () => {
    const onDone = vi.fn();
    render(<FinishSetup runtime={runtime as never} marker={marker} onDone={onDone} onCancel={vi.fn()} onStartOver={vi.fn()} />);
    const field = screen.getByLabelText('Recovery key you saved');
    fireEvent.change(field, { target: { value: formatRecoveryKey(createRecoveryKey()) } });
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('None of your keys opens the existing key backup.');
    expect(protectHistory).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Replace the backup and finish' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(protectHistory).toHaveBeenCalledTimes(1);
  });
});
