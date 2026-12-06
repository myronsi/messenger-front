import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from '@/shared/ui/sonner';
import { LinkHistorySetting } from './LinkHistorySetting';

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
  state.details = { chat_id: '42', encrypted_since: '2026-12-01T00:00:00Z', encrypted_until: null, history_for_link_joins: false };
  state.update.mockReturnValue({ unwrap: () => Promise.resolve() });
});

describe('LinkHistorySetting', () => {
  it('lets an admin of an encrypted group give link joiners the earlier messages, off by default', async () => {
    render(<LinkHistorySetting chatId="42" role="admin" />);
    expect(screen.getByText('New members by link see earlier messages')).toBeInTheDocument();
    expect(screen.getByTestId('group-link-history')).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByTestId('group-link-history'));

    expect(state.update).toHaveBeenCalledWith({ chatId: '42', history_for_link_joins: true });
    await waitFor(() => expect(screen.getByTestId('group-link-history')).toHaveAttribute('aria-checked', 'true'));
  });

  it('turns the switch back when saving fails', async () => {
    state.update.mockReturnValue({ unwrap: () => Promise.reject({ status: 403 }) });
    render(<LinkHistorySetting chatId="42" role="owner" />);
    fireEvent.click(screen.getByTestId('group-link-history'));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('The setting could not be saved. Try again.'));
    expect(screen.getByTestId('group-link-history')).toHaveAttribute('aria-checked', 'false');
  });

  it.each([
    ['a member', 'member', {}],
    ['a group without encryption', 'owner', { encrypted_since: null }],
    ['a group switched off again', 'owner', { encrypted_until: '2026-12-02T00:00:00Z' }],
  ])('is not shown for %s', (_, role, extra) => {
    state.details = { ...state.details, ...extra };
    const { container } = render(<LinkHistorySetting chatId="42" role={role} />);
    expect(container).toBeEmptyDOMElement();
  });
});
