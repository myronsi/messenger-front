import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HistoryLoading } from './HistoryLoading';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const waiting = new Set<string>();
  const received = new Set<string>();
  const sharing = {
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    waitingForJoin: (chatId: string) => waiting.has(chatId),
    historyReceived: (chatId: string) => received.has(chatId),
    noteHistoryPending: vi.fn(),
    receive: vi.fn(async () => 0),
  };
  return {
    listeners, waiting, received, sharing,
    session: { historySharing: sharing, runtime: { keysChanged: vi.fn() } },
    changed: () => listeners.forEach((listener) => listener()),
  };
});

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations }) };
});
vi.mock('../model/useE2eeSession', () => ({ useE2eeSession: () => ({ session: h.session, state: { status: 'ready', userId: '@1003:messenger' } }) }));

beforeEach(() => {
  h.waiting.clear();
  h.received.clear();
  vi.clearAllMocks();
});

describe('HistoryLoading', () => {
  it('shows "Loading earlier messages…" while a new member waits for the inviter\'s bundle', () => {
    h.waiting.add('77');
    render(<HistoryLoading chatId="77" historyPending={false} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading earlier messages…');

    act(() => {
      h.waiting.delete('77');
      h.changed();
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows "Loading earlier encrypted messages…" while the group says the history is pending, and asks for it', () => {
    render(<HistoryLoading chatId="77" historyPending />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading earlier encrypted messages…');
    expect(h.sharing.noteHistoryPending).toHaveBeenCalledWith('77', true);
    expect(h.sharing.receive).toHaveBeenCalled();

    act(() => {
      h.received.add('77');
      h.changed();
    });
    expect(screen.queryByRole('status')).toBeNull();
  });
});
