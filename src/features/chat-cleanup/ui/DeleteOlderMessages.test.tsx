import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestDeleteOlder } from '@/entities/message';
import { DeleteOlderHost, UnencryptedHistoryRow } from './DeleteOlderMessages';

const mocks = vi.hoisted(() => ({ clearHistory: vi.fn(), toast: vi.fn(), toasts: [] as (() => ReactNode)[] }));

vi.mock('@/entities/message', () => vi.importActual('@/entities/message/model/olderHistoryRequest'));
vi.mock('@/entities/chat', () => ({
  useDeleteChatMutation: () => [vi.fn()],
  useClearChatHistoryMutation: () => [mocks.clearHistory],
}));
vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en } = await vi.importActual<typeof import('@/shared/lang/en')>('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations: en }) };
});
vi.mock('@/shared/ui/sonner', () => ({
  toast: Object.assign(mocks.toast, {
    custom: (show: () => ReactNode) => { mocks.toasts.push(show); return mocks.toasts.length; },
    dismiss: vi.fn(),
  }),
}));

const direct = { chatId: '7', name: 'Anna', isGroup: false, isSaved: false, canClearForEveryone: true };
const group = (canClearForEveryone: boolean) => ({ chatId: '8', name: 'Team', isGroup: true, isSaved: false, canClearForEveryone });
const everyoneOption = () => screen.queryByRole('checkbox', { name: 'Delete for everyone' });

const confirmAndWait = async (forEveryone: boolean) => {
  if (forEveryone) fireEvent.click(screen.getByRole('checkbox', { name: 'Delete for everyone' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await act(async () => { vi.advanceTimersByTime(5000); });
};

describe('delete older messages', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.clearHistory.mockReset().mockReturnValue({ unwrap: () => Promise.resolve() });
    mocks.toast.mockReset();
    mocks.toasts.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ['a member of a direct chat', direct, true],
    ['a group owner or admin', group(true), true],
    ['a group member', group(false), false],
  ])('offers "for everyone" to %s only when allowed', (_who, target, everyone) => {
    render(<UnencryptedHistoryRow target={target} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete unencrypted history' }));
    expect(screen.getByRole('dialog', { name: 'Delete older messages?' })).toBeInTheDocument();
    expect(screen.getByText(/The server deletes them once every member has done the same/)).toBeInTheDocument();
    if (everyone) expect(everyoneOption()).toBeInTheDocument();
    else expect(everyoneOption()).not.toBeInTheDocument();
  });

  it('clears only the plain history for everyone after the undo countdown', async () => {
    render(<UnencryptedHistoryRow target={group(true)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete unencrypted history' }));
    expect(screen.getByText(/Reported messages stay with the report/)).toBeInTheDocument();
    await confirmAndWait(true);
    expect(mocks.clearHistory).toHaveBeenCalledWith({ chatId: '8', scope: 'everyone', upTo: 'encryption' });
  });

  it('clears it for me when the box stays empty', async () => {
    render(<UnencryptedHistoryRow target={direct} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete unencrypted history' }));
    await confirmAndWait(false);
    expect(mocks.clearHistory).toHaveBeenCalledWith({ chatId: '7', scope: 'me', upTo: 'encryption' });
  });

  it('says there is nothing to delete when the chat never switched', async () => {
    mocks.clearHistory.mockReturnValue({ unwrap: () => Promise.reject({ status: 422, data: { code: 'chat_not_encrypted', detail: 'not encrypted' } }) });
    render(<UnencryptedHistoryRow target={direct} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete unencrypted history' }));
    await confirmAndWait(false);
    expect(mocks.toast).toHaveBeenCalledWith('There are no older messages to delete.');
  });

  it('opens the dialog from the line only in the chat it belongs to', () => {
    render(<><DeleteOlderHost target={direct} /><DeleteOlderHost target={group(false)} /></>);
    act(() => requestDeleteOlder('8'));
    expect(screen.getAllByRole('dialog', { name: 'Delete older messages?' })).toHaveLength(1);
    expect(everyoneOption()).not.toBeInTheDocument();
  });
});
