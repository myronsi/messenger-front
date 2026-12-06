import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PasskeyOpensNothing, PasskeyWithoutPrf, type PasskeyUnlock } from '../model/passkeyUnlock';
import { PasskeyUnlockSettings } from './PasskeyUnlockSettings';
import { UnlockWithPasskey } from './UnlockWithPasskey';
import { HISTORY_UNLOCK_PRF_SALT } from '@/shared/auth/historyUnlockPrf';
import { encodeBase64 } from '@/shared/lib/secretCipher';

const listUnlocks = vi.fn();
const enroll = vi.fn();
const removeUnlock = vi.fn();
const unlockWithPasskey = vi.fn();
const listPasskeys = vi.fn();
const reauth = vi.fn();
const runtime = { use: vi.fn(), keysChanged: vi.fn(), flushSoon: vi.fn() };

const unlock = (credentialId: string, keyId = `passkey_${credentialId}`): PasskeyUnlock => ({
  keyId,
  credentialId,
  description: { algorithm: 'm.secret_storage.v1.aes-hmac-sha2', iv: 'iv', mac: 'mac', passkey: { credential_id: credentialId, prf_salt: 'salt' } },
});

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});
vi.mock('@simplewebauthn/browser', () => ({ browserSupportsWebAuthn: () => true }));
vi.mock('@/shared/api/passkeys', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/api/passkeys')>(),
  listPasskeys: () => listPasskeys(),
}));
vi.mock('../model/keyApi', () => ({ keyApi: { reauth: (...args: unknown[]) => reauth(...args) } }));
vi.mock('../model/passkeyUnlock', async (importOriginal) => ({
  ...await importOriginal<typeof import('../model/passkeyUnlock')>(),
  listPasskeyUnlocks: () => listUnlocks(),
  enrollPasskeyUnlock: (...args: unknown[]) => enroll(...args),
  removePasskeyUnlock: (...args: unknown[]) => removeUnlock(...args),
  unlockWithPasskey: (...args: unknown[]) => unlockWithPasskey(...args),
}));

describe('passkey unlock settings', () => {
  beforeEach(() => {
    listUnlocks.mockReset().mockResolvedValue([unlock('cred-a')]);
    listPasskeys.mockReset().mockResolvedValue([
      { id: 'cred-a', name: 'Laptop', created_at: '2026-12-01T00:00:00Z', last_used_at: null },
      { id: 'cred-b', name: 'Phone', created_at: '2026-12-02T00:00:00Z', last_used_at: null },
    ]);
    enroll.mockReset().mockResolvedValue('passkey_cred-b');
    removeUnlock.mockReset().mockResolvedValue(undefined);
    reauth.mockReset().mockResolvedValue({ expires_in: 300 });
  });

  it('lists each unlock with its passkey name and the help text', async () => {
    render(<PasskeyUnlockSettings runtime={runtime} />);
    expect(await screen.findByText('Laptop')).toBeInTheDocument();
    expect(screen.getByText(/A synced passkey unlocks every device that has it/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop Laptop from unlocking your history' })).toBeInTheDocument();
  });

  it('asks to add an older unlock again so that it works right at sign-in', async () => {
    const atSignIn = unlock('cred-b');
    atSignIn.description.passkey.prf_salt = encodeBase64(HISTORY_UNLOCK_PRF_SALT);
    listUnlocks.mockResolvedValue([unlock('cred-a'), atSignIn]);
    render(<PasskeyUnlockSettings runtime={runtime} />);
    expect(await screen.findByText('Phone')).toBeInTheDocument();
    expect(screen.getAllByTestId('passkey-add-again')).toHaveLength(1);
    expect(screen.getByText('Laptop').parentElement).toHaveTextContent('Add this passkey again to unlock your history right when you sign in with it.');
  });

  it('confirms with the password, then enrolls with one of the sign-in passkeys', async () => {
    render(<PasskeyUnlockSettings runtime={runtime} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a passkey' }));
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(reauth).toHaveBeenCalledWith({ password: 'secret' }));
    expect(enroll).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Choose the passkey' }));

    await waitFor(() => expect(enroll).toHaveBeenCalledWith(expect.objectContaining({ runtime }), ['cred-a', 'cred-b']));
    expect(await screen.findByText('This passkey now unlocks your history.')).toBeInTheDocument();
  });

  it('says when the passkey has no PRF and writes nothing', async () => {
    enroll.mockRejectedValue(new PasskeyWithoutPrf());
    render(<PasskeyUnlockSettings runtime={runtime} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a passkey' }));
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose the passkey' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("This passkey can't unlock your history.");
  });

  it('removes an unlock after the password', async () => {
    render(<PasskeyUnlockSettings runtime={runtime} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Stop Laptop from unlocking your history' }));
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(removeUnlock).toHaveBeenCalledWith(expect.anything(), 'passkey_cred-a'));
    expect(await screen.findByText('This passkey no longer unlocks your history.')).toBeInTheDocument();
  });

  it('asks for a sign-in passkey first when there is none', async () => {
    listUnlocks.mockResolvedValue([]);
    listPasskeys.mockResolvedValue([]);
    render(<PasskeyUnlockSettings runtime={runtime} />);
    expect(await screen.findByText('Add a passkey in Security first. Then it can unlock your history too.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a passkey' })).not.toBeInTheDocument();
  });
});

describe('unlock with a passkey', () => {
  beforeEach(() => {
    listUnlocks.mockReset().mockResolvedValue([unlock('cred-a')]);
    unlockWithPasskey.mockReset().mockResolvedValue({ crossSigning: {} });
  });

  it('shows the button only when a passkey unlock exists', async () => {
    listUnlocks.mockResolvedValue([]);
    render(<UnlockWithPasskey runtime={runtime} onDone={() => undefined} />);
    await waitFor(() => expect(listUnlocks).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Unlock with a passkey' })).not.toBeInTheDocument();
  });

  it('unlocks with the listed passkeys and reports done', async () => {
    const onDone = vi.fn();
    render(<UnlockWithPasskey runtime={runtime} onDone={onDone} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Unlock with a passkey' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(unlockWithPasskey).toHaveBeenCalledWith(expect.objectContaining({ runtime }), [unlock('cred-a')]);
  });

  it('says when the passkey opens nothing', async () => {
    unlockWithPasskey.mockRejectedValue(new PasskeyOpensNothing());
    render(<UnlockWithPasskey runtime={runtime} onDone={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Unlock with a passkey' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("This passkey doesn't open your history protection.");
  });
});
