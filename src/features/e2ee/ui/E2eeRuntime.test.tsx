import { render, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { RuntimeStatus } from '../model/runtimeTypes';
import E2eeRuntime from './E2eeRuntime';

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const progress = new Set<(chatId: string, percent: number) => void>();
  const state = { status: 'starting' as RuntimeStatus };
  return {
    listeners,
    progress,
    state,
    toast: Object.assign(vi.fn(), { error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }),
    setupNeeded: { handler: null as ((chatId: string) => void) | null },
    openChat: vi.fn(),
    stop: vi.fn(),
    session: {
      runtime: {
        getState: () => ({ status: state.status, userId: null }),
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
      },
      startE2eeSession: vi.fn(),
      subscribeHistoryProgress: (listener: (chatId: string, percent: number) => void) => {
        progress.add(listener);
        return () => { progress.delete(listener); };
      },
    },
  };
});

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ translations, language: 'en' }) };
});
vi.mock('@/shared/lib/e2eeFlag', () => ({ isE2eeEnabled: () => true }));
vi.mock('@/shared/ui/sonner', () => ({ toast: mocks.toast }));
vi.mock('../model/runtimeLoader', () => ({ loadE2eeSession: async () => mocks.session }));
vi.mock('@/shared/lib/encryptedText', () => ({ setEncryptedTextProvider: vi.fn() }));
vi.mock('../model/textProvider', () => ({ createTextProvider: () => ({}) }));
vi.mock('./VerificationDialog', () => ({ VerificationDialog: () => null }));
vi.mock('./SetupToJoinDialog', () => ({ SetupToJoinDialog: () => null }));
vi.mock('./ProtectMessagesDialog', () => ({ ProtectMessagesDialog: () => null }));
vi.mock('../model/useSetupPromptSync', () => ({ useSetupPromptSync: vi.fn() }));
vi.mock('../model/useSignInUnlock', () => ({ useSignInUnlock: vi.fn() }));
vi.mock('../model/useAskOwnDevices', () => ({ useAskOwnDevices: vi.fn() }));
vi.mock('@/shared/lib/useOpenEncryptionSetup', () => ({ useOpenEncryptionSetup: () => vi.fn() }));
vi.mock('../model/useSetupStateSync', () => ({
  useSetupStateSync: (handler: (chatId: string) => void) => { mocks.setupNeeded.handler = handler; },
}));
vi.mock('@/shared/lib/notifications/openChat', () => ({ openNotificationChatInApp: mocks.openChat }));

beforeEach(() => {
  mocks.state.status = 'starting';
  mocks.toast.error.mockClear();
  mocks.session.startE2eeSession.mockReset().mockReturnValue(mocks.stop);
});

it('tells the user to reload when the crypto module fails its integrity check', async () => {
  const { unmount } = render(<E2eeRuntime />);
  await waitFor(() => expect(mocks.session.startE2eeSession).toHaveBeenCalled());
  expect(mocks.toast.error).not.toHaveBeenCalled();

  mocks.state.status = 'integrity-failed';
  mocks.listeners.forEach((listener) => listener());

  expect(mocks.toast.error).toHaveBeenCalledWith('Encryption could not start safely. Reload the page.', expect.objectContaining({
    id: 'e2ee-integrity-failed',
    duration: Infinity,
    action: expect.objectContaining({ label: 'Reload' }),
  }));
  unmount();
  expect(mocks.stop).toHaveBeenCalled();
  expect(mocks.listeners.size).toBe(0);
});

it('shows the progress of a large history bundle for a new member and closes it when the upload is done', async () => {
  const { unmount } = render(<E2eeRuntime />);
  await waitFor(() => expect(mocks.progress.size).toBe(1));

  mocks.progress.forEach((listener) => listener('77', 42.4));
  mocks.progress.forEach((listener) => listener('77', 100));

  expect(mocks.toast.loading).toHaveBeenCalledWith('Sharing earlier messages with a new member… 42 %', { id: 'e2ee-history-77' });
  expect(mocks.toast.dismiss).toHaveBeenCalledWith('e2ee-history-77');
  unmount();
  expect(mocks.progress.size).toBe(0);
});

it('offers to open a group that turned on encryption while this user has no setup', () => {
  render(<E2eeRuntime />);
  mocks.setupNeeded.handler?.('12');
  expect(mocks.toast).toHaveBeenCalledWith('A group turned on end-to-end encryption. Set up encryption to keep reading it.', expect.objectContaining({
    id: 'e2ee-setup-needed-12',
    action: expect.objectContaining({ label: 'Open' }),
  }));
  const options = mocks.toast.mock.lastCall?.[1] as { action: { onClick: () => void } };
  options.action.onClick();
  expect(mocks.openChat).toHaveBeenCalledWith('12');
});
