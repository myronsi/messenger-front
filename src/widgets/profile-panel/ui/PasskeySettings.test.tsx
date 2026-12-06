import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import { PasskeySettings } from './PasskeySettings';

const remove = vi.fn();
const findHistoryUnlock = vi.fn();
const removeHistoryUnlock = vi.fn();
const order: string[] = [];
const historyUnlock = {
  keyId: 'passkey_1', credentialId: 'cred-a',
  description: { algorithm: 'm.secret_storage.v1.aes-hmac-sha2', iv: 'iv', mac: 'mac', passkey: { credential_id: 'cred-a', prf_salt: 'salt' } },
};
const keys = [
  { id: 'cred-a', name: 'Laptop', created_at: '2026-12-01T00:00:00Z', last_used_at: null },
  { id: 'cred-b', name: 'Phone', created_at: '2026-12-02T00:00:00Z', last_used_at: null },
];

vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ language: 'en', translations: en }) }));
vi.mock('@simplewebauthn/browser', () => ({ browserSupportsWebAuthn: () => true }));
vi.mock('@/shared/hooks/redux', () => ({ useAppDispatch: () => vi.fn() }));
vi.mock('../model/useAccountTwoFactor', () => ({ useAccountTwoFactor: () => ({ confirm: (run: (code?: string) => Promise<unknown>) => run(), dialog: null }) }));
vi.mock('@/features/profile', () => ({
  recoveryApi: { util: { invalidateTags: () => ({ type: 'noop' }) } },
  useGetPasskeysQuery: () => ({ data: keys, isLoading: false, error: undefined }),
}));
vi.mock('@/features/e2ee', () => ({
  isE2eeEnabled: () => true,
  findHistoryUnlock: (...args: unknown[]) => findHistoryUnlock(...args),
  removeHistoryUnlock: (...args: unknown[]) => removeHistoryUnlock(...args),
}));
vi.mock('@/shared/api/client', () => ({ apiClient: { DELETE: (...args: unknown[]) => remove(...args) } }));

const startRemoving = async () => {
  render(<PasskeySettings locked={false} enabled />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove Laptop' }));
  await waitFor(() => expect(findHistoryUnlock).toHaveBeenCalledWith('cred-a'));
};

describe('removing a passkey that unlocks the history', () => {
  beforeEach(() => {
    order.length = 0;
    findHistoryUnlock.mockReset().mockResolvedValue(historyUnlock);
    removeHistoryUnlock.mockReset().mockImplementation(async () => { order.push('unlock'); });
    remove.mockReset().mockImplementation(async () => { order.push('passkey'); return {}; });
  });

  it('offers to remove the unlock too, asks for the password, and removes the unlock first', async () => {
    await startRemoving();
    expect(await screen.findByText(en.securityPage.passkeyUnlocksHistory)).toBeInTheDocument();
    const confirm = screen.getByRole('button', { name: 'Confirm removal' });
    expect(confirm).toBeDisabled();

    fireEvent.change(screen.getByLabelText(en.securityPage.currentPassword), { target: { value: 'secret' } });
    fireEvent.click(confirm);

    await waitFor(() => expect(order).toEqual(['unlock', 'passkey']));
    expect(removeHistoryUnlock).toHaveBeenCalledWith(historyUnlock, { password: 'secret' });
  });

  it('keeps the passkey when the unlock cannot be removed', async () => {
    removeHistoryUnlock.mockRejectedValue(new Error('denied'));
    await startRemoving();
    fireEvent.change(await screen.findByLabelText(en.securityPage.currentPassword), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));
    expect(await screen.findByText(en.securityPage.historyUnlockRemoveFailed)).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
  });

  it('removes only the passkey when the box is unticked', async () => {
    await startRemoving();
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));
    await waitFor(() => expect(order).toEqual(['passkey']));
    expect(removeHistoryUnlock).not.toHaveBeenCalled();
  });
});
