import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isE2eeOnboardingStopped, setE2eeOnboarding } from '@/shared/lib/e2eeOnboarding';
import { problem } from '../test/fakeKeyServer';
import { useChatEncryption } from '../model/useChatEncryption';
import { useE2eeSession } from '../model/useE2eeSession';
import { HistoryProtectionSettings } from './HistoryProtectionSettings';

const mocks = vi.hoisted(() => ({ readProtection: vi.fn(), protectHistory: vi.fn(), switchDirectChat: vi.fn() }));
const runtimeState = { status: 'ready', userId: '@u:messenger' };

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});
vi.mock('@/shared/lib/e2eeFlag', () => ({ isE2eeEnabled: () => true }));
vi.mock('../model/runtimeLoader', () => ({
  loadE2eeSession: async () => ({
    runtime: { subscribe: () => () => undefined, subscribeKeys: () => () => undefined, getState: () => runtimeState, sessionKey: () => ({}) },
  }),
}));
vi.mock('../model/setup', async (importOriginal) => ({
  ...await importOriginal<typeof import('../model/setup')>(),
  readProtection: (...args: unknown[]) => mocks.readProtection(...args),
  protectHistory: (...args: unknown[]) => mocks.protectHistory(...args), wouldReplaceBackup: async () => false,
}));
vi.mock('../model/chatSwitch', async (importOriginal) => ({
  ...await importOriginal<typeof import('../model/chatSwitch')>(),
  switchDirectChat: (...args: unknown[]) => mocks.switchDirectChat(...args),
}));
vi.mock('../model/accountApi', () => ({ replaceWithDeviceRecoveryKey: async () => undefined, reauthWithRecoveryKey: async () => undefined }));
vi.mock('@/shared/lib/copyText', () => ({ copyText: async () => true }));
vi.mock('@/shared/auth/session', () => ({ getAccessToken: () => 'token' }));
vi.mock('@/shared/auth/tokenClaims', () => ({ getTokenSubject: () => '42' }));
vi.mock('../model/keyApi', () => ({ keyApi: { getAccountData: async () => null } }));

const turnOn = () => screen.queryByRole('button', { name: 'Turn on history protection' });

describe('history protection while setup is paused', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.readProtection.mockReset().mockResolvedValue('off');
    mocks.protectHistory.mockReset();
    mocks.switchDirectChat.mockReset().mockResolvedValue({ kind: 'not-ready' });
  });
  afterEach(() => setE2eeOnboarding('open'));

  it('says the encryption is not independently audited and links the help topic', async () => {
    render(<HistoryProtectionSettings username="anna" />);
    expect(await screen.findByTestId('e2ee-not-audited')).toHaveTextContent('This encryption has not been independently audited yet.');
    expect(screen.getByRole('link', { name: 'Learn more' })).toHaveAttribute('href', expect.stringMatching(/#encryption$/));
  });

  it('shows a verified device that still waits for its keys as finishing, with the recovery key as a way out', async () => {
    mocks.readProtection.mockResolvedValue('finishing');
    render(<HistoryProtectionSettings username="anna" />);
    await waitFor(() => expect(screen.getByTestId('e2ee-finishing').parentElement).toHaveTextContent(/This device is verified\. Finishing setup…/));
    expect(screen.queryByRole('button', { name: 'Verify with another device' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use recovery key' })).toBeInTheDocument();
  });

  it('hides the setup offer while GET /me says e2ee_onboarding: stopped', async () => {
    setE2eeOnboarding('stopped');
    render(<HistoryProtectionSettings username="anna" />);
    expect(await screen.findByTestId('e2ee-setup-paused')).toHaveTextContent('Encryption setup is paused. Try again later.');
    expect(turnOn()).not.toBeInTheDocument();
  });

  it('shows the paused message when the server closes setup during the setup', async () => {
    mocks.protectHistory.mockRejectedValue(problem(403, 'e2ee_onboarding_closed'));
    render(<HistoryProtectionSettings username="anna" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on history protection' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy recovery key' })); });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'pass-word' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Encryption setup is paused. Try again later.');
    expect(isE2eeOnboardingStopped()).toBe(true);
  });

  it('keeps existing encrypted chats encrypted and switches no plain chat while paused', async () => {
    setE2eeOnboarding('stopped');
    expect(renderHook(() => useChatEncryption('7', '2026-12-01T10:00:00Z')).result.current.encrypted).toBe(true);
    const plain = renderHook(() => ({ chat: useChatEncryption('8', null), session: useE2eeSession() }));
    await waitFor(() => expect(plain.result.current.session.state.status).toBe('ready'));
    expect(mocks.switchDirectChat).not.toHaveBeenCalled();
    expect(plain.result.current.chat.encrypted).toBe(false);
    act(() => setE2eeOnboarding('open'));
    await waitFor(() => expect(mocks.switchDirectChat).toHaveBeenCalledTimes(1));
  });
});
