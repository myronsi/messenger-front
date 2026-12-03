import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicGroupFallback } from './PublicGroupFallback';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations }) };
});
vi.mock('./ChannelPreview', () => ({ ChannelPreview: () => <div data-testid="channel-preview" /> }));

const state = vi.hoisted(() => ({ preview: null as unknown }));
vi.mock('@/entities/group', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/entities/group')>(),
  useGetPublicGroupQuery: () => ({ data: state.preview, isLoading: false }),
  useJoinGroupMutation: () => [vi.fn(), { isLoading: false }],
}));

const group = (group_mode: 'group' | 'channel') => ({ name: 'Rust news', public_name: 'rustnews', description: '', avatar_url: null, member_count: 40, group_mode });
const show = () => render(<MemoryRouter><PublicGroupFallback name="rustnews" fallback={<p>none</p>} /></MemoryRouter>);

beforeEach(() => { state.preview = null; });

describe('PublicGroupFallback', () => {
  it('lets a non-member read a channel before subscribing', () => {
    state.preview = { chat_id: null, group: group('channel') };
    show();
    expect(screen.getByTestId('channel-preview')).toBeInTheDocument();
    expect(screen.getByTestId('group-join-button')).toHaveTextContent('Subscribe');
    expect(screen.getByTestId('channel-preview-subscribe')).toHaveTextContent('Subscribe');
    expect(screen.getByText('40 subscribers')).toBeInTheDocument();
  });

  it('shows no preview for a group or for a channel the user is already in', () => {
    state.preview = { chat_id: null, group: group('group') };
    const { unmount } = show();
    expect(screen.queryByTestId('channel-preview')).not.toBeInTheDocument();
    expect(screen.getByTestId('group-join-button')).toHaveTextContent('Join group');
    unmount();
    state.preview = { chat_id: '9', group: group('channel') };
    show();
    expect(screen.queryByTestId('channel-preview')).not.toBeInTheDocument();
    expect(screen.queryByTestId('channel-preview-subscribe')).not.toBeInTheDocument();
  });
});
