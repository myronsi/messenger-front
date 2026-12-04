import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from '@/shared/ui/sonner';
import { ChannelOptions } from './ChannelOptions';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations }) };
});
vi.mock('@/shared/ui/sonner', () => ({ toast: vi.fn() }));

const state = vi.hoisted(() => ({ details: {} as Record<string, unknown>, update: vi.fn() }));
vi.mock('@/entities/chat', () => ({ useGetGroupDetailsQuery: () => ({ data: state.details }) }));
vi.mock('../api/channelSettingsApi', () => ({ useUpdateChannelSettingsMutation: () => [state.update, { isLoading: false }] }));

beforeEach(() => {
  vi.clearAllMocks();
  state.details = { chat_id: '42', sensitive: false, recommendable: true };
  state.update.mockReturnValue({ unwrap: () => Promise.resolve() });
});

describe('ChannelOptions', () => {
  it('lets the owner mark the channel 18+ and stop recommendations', async () => {
    render(<ChannelOptions chatId="42" role="owner" />);
    expect(screen.getByTestId('channel-recommendable')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByTestId('channel-sensitive'));
    expect(state.update).toHaveBeenCalledWith({ chatId: '42', sensitive: true });
    await waitFor(() => expect(screen.getByTestId('channel-sensitive')).toHaveAttribute('aria-checked', 'true'));
    fireEvent.click(screen.getByTestId('channel-recommendable'));
    expect(state.update).toHaveBeenLastCalledWith({ chatId: '42', recommendable: false });
  });

  it('keeps the 18+ mark that moderation set', () => {
    state.details = { ...state.details, sensitive: false, sensitive_by_staff: true };
    render(<ChannelOptions chatId="42" role="owner" />);
    expect(screen.getByTestId('channel-sensitive')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('channel-sensitive')).toBeDisabled();
    expect(screen.getByText('Moderation marked this channel 18+. Only moderation can remove the mark.')).toBeInTheDocument();
  });

  it('turns the switch back when saving fails', async () => {
    state.update.mockReturnValue({ unwrap: () => Promise.reject({ status: 403 }) });
    render(<ChannelOptions chatId="42" role="owner" />);
    fireEvent.click(screen.getByTestId('channel-sensitive'));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Could not save. Try again.'));
    expect(screen.getByTestId('channel-sensitive')).toHaveAttribute('aria-checked', 'false');
  });

  it('lets admins sign posts and tells them that only the owner changes the rest', () => {
    render(<ChannelOptions chatId="42" role="admin" />);
    fireEvent.click(screen.getByTestId('channel-sign-posts'));
    expect(state.update).toHaveBeenCalledWith({ chatId: '42', sign_posts: true });
    expect(screen.queryByTestId('channel-sensitive')).not.toBeInTheDocument();
    expect(screen.getByTestId('channel-options-owner-only')).toBeInTheDocument();
  });
});
