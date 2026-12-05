import { render, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { RuntimeStatus } from '../model/runtimeTypes';
import E2eeRuntime from './E2eeRuntime';

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { status: 'starting' as RuntimeStatus };
  return {
    listeners,
    state,
    toast: { error: vi.fn() },
    stop: vi.fn(),
    session: {
      runtime: {
        getState: () => ({ status: state.status, userId: null }),
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
      },
      startE2eeSession: vi.fn(),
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
