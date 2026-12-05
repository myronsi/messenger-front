import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerificationView } from '../model/verification';
import { VerificationDialog } from './VerificationDialog';

const flow = { accept: vi.fn(), confirm: vi.fn(), cancel: vi.fn() };
let views: VerificationView[] = [];
const listeners = new Set<() => void>();
const setViews = (next: VerificationView[]) => {
  views = next;
  listeners.forEach((listener) => listener());
};

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});
vi.mock('@/entities/user', () => ({ useGetUserByIdQuery: () => ({ data: { display_name: 'Ben', username: 'ben' } }) }));
vi.mock('../model/useVerifications', async (importOriginal) => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  return {
    ...await importOriginal<typeof import('../model/useVerifications')>(),
    useVerifications: () => ({ flow, views: useSyncExternalStore(subscribe, () => views) }),
  };
});

const EMOJI = ['🐶', '🐱', '🦁', '🐎', '🦄', '🐷', '🐘'].map((symbol, index) => ({ symbol, description: `Animal ${index}` }));

const view = (patch: Partial<VerificationView>): VerificationView => ({
  id: '@u:messenger|flow', userId: '@u:messenger', deviceId: 'c3a6e4d8-2a9d', own: true, weStarted: false, stage: 'requested', emoji: null, cancelCode: null, ...patch,
});

describe('VerificationDialog', () => {
  beforeEach(() => {
    views = [];
    Object.values(flow).forEach((mock) => mock.mockReset().mockResolvedValue(undefined));
  });

  it('accepts a request from another own device, compares emoji and confirms', async () => {
    setViews([view({})]);
    render(<VerificationDialog />);
    expect(screen.getByRole('status')).toHaveTextContent('Your device c3a6e4d8 asks to be verified.');
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(flow.accept).toHaveBeenCalledWith('@u:messenger|flow'));

    act(() => setViews([view({ stage: 'emoji', emoji: EMOJI })]));
    expect(screen.getByTestId('verification-emoji').querySelectorAll('li')).toHaveLength(7);
    fireEvent.click(screen.getByRole('button', { name: 'They match' }));
    await waitFor(() => expect(flow.confirm).toHaveBeenCalledWith('@u:messenger|flow'));

    act(() => setViews([view({ stage: 'done' })]));
    expect(screen.getByRole('status')).toHaveTextContent('Your other device is verified and gets your keys.');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('verification-dialog')).not.toBeInTheDocument();
  });

  it('cancels when the emoji differ and says so', async () => {
    setViews([view({ stage: 'emoji', emoji: EMOJI })]);
    render(<VerificationDialog />);
    fireEvent.click(screen.getByRole('button', { name: "They don't match" }));
    await waitFor(() => expect(flow.cancel).toHaveBeenCalledWith('@u:messenger|flow'));
    act(() => setViews([view({ stage: 'cancelled', cancelCode: 'm.mismatched_sas' })]));
    expect(screen.getByRole('status')).toHaveTextContent("The emoji didn't match, so nothing was verified.");
  });

  it('does not open for requests that ended before it saw them', () => {
    setViews([view({ stage: 'done' }), view({ id: '@u:messenger|old', stage: 'cancelled' })]);
    render(<VerificationDialog />);
    expect(screen.queryByTestId('verification-dialog')).not.toBeInTheDocument();
  });

  it('cancels the requests to all devices of a contact together', async () => {
    const ben = { userId: '@ben:messenger', own: false, weStarted: true };
    setViews([view({ ...ben, id: '@ben:messenger|a' }), view({ ...ben, id: '@ben:messenger|b' })]);
    render(<VerificationDialog />);
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for Ben to accept');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(flow.cancel.mock.calls.map(([id]) => id).sort()).toEqual(['@ben:messenger|a', '@ben:messenger|b']));
  });
});
