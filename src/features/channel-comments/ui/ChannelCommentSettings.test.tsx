import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChannelCommentSettings } from './ChannelCommentSettings';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations }) };
});
vi.mock('@/shared/ui/sonner', () => ({ toast: vi.fn() }));
vi.mock('@/entities/chat', () => ({
  useGetGroupDetailsQuery: () => ({ data: { chat_id: '42', comments_enabled: true, comment_slow_mode: 0, notify_comments: false } }),
}));

const api = vi.hoisted(() => ({ update: vi.fn(), notify: vi.fn(), unban: vi.fn(), bans: [] as unknown[] }));
const ok = () => ({ unwrap: () => Promise.resolve() });
vi.mock('../api/commentsApi', () => ({
  COMMENT_SLOW_MODES: [0, 10, 30, 60, 300, 900, 3600],
  useUpdateChannelCommentsMutation: () => [api.update, { isLoading: false }],
  useSetCommentNotificationsMutation: () => [api.notify, { isLoading: false }],
  useUnbanCommenterMutation: () => [api.unban, { isLoading: false }],
  useGetCommentBansQuery: () => ({ data: api.bans, isLoading: false, isError: false, refetch: vi.fn() }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  api.update.mockReturnValue(ok());
  api.notify.mockReturnValue(ok());
  api.unban.mockReturnValue(ok());
  api.bans = [{ user: { id: '7', username: 'troll', display_name: 'Troll' }, banned_by: '1', created_at: 't' }];
});

describe('ChannelCommentSettings', () => {
  it('lets the owner turn comments off, pick a slow mode and get comment notifications', async () => {
    render(<ChannelCommentSettings chatId="42" role="owner" />);
    fireEvent.click(screen.getByTestId('comments-enabled'));
    expect(api.update).toHaveBeenCalledWith({ chatId: '42', comments_enabled: false });
    await waitFor(() => expect(screen.getByTestId('comments-enabled')).toHaveAttribute('aria-checked', 'false'));
    expect(screen.getByTestId('slow-mode-30')).toBeDisabled();
    fireEvent.click(screen.getByTestId('comments-enabled'));
    fireEvent.click(screen.getByRole('radio', { name: '5 min' }));
    expect(api.update).toHaveBeenLastCalledWith({ chatId: '42', comment_slow_mode: 300 });
    expect(screen.getByRole('radio', { name: '5 min' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByTestId('comment-notifications'));
    expect(api.notify).toHaveBeenCalledWith({ chatId: '42', enabled: true });
  });

  it('shows moderators only the ban list, where they can let someone comment again', () => {
    render(<ChannelCommentSettings chatId="42" role="moderator" />);
    expect(screen.queryByTestId('comments-enabled')).not.toBeInTheDocument();
    expect(screen.queryByTestId('comment-notifications')).not.toBeInTheDocument();
    expect(screen.getByTestId('comment-ban')).toHaveTextContent('@troll');
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    expect(api.unban).toHaveBeenCalledWith({ chatId: '42', userId: '7' });
  });

  it('says when nobody is banned', () => {
    api.bans = [];
    render(<ChannelCommentSettings chatId="42" role="admin" />);
    expect(screen.getByText('Nobody is banned from commenting.')).toBeInTheDocument();
  });
});
