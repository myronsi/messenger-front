import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import { DiscoverChannels } from './DiscoverChannels';

const state = vi.hoisted(() => ({ args: [] as unknown[] }));
vi.mock('@/entities/group', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/entities/group')>(),
  useDiscoverChannelsQuery: (arg: unknown) => {
    state.args.push(arg);
    return {
      currentData: [{ chat_id: null, group: { name: 'Rust news', public_name: 'rustnews', description: '', avatar_url: null, member_count: 12,
        group_mode: 'channel', category: 'tech', tags: ['rust', 'systems'] } }],
      isFetching: false, isError: false,
    };
  },
}));
vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations }) };
});
vi.mock('@/shared/ui/profile/PublicAvatar', () => ({ PublicAvatar: () => <span /> }));
vi.mock('@/shared/lib/ownLink', () => ({ openOwnLink: vi.fn() }));

const last = () => state.args[state.args.length - 1];

beforeEach(() => { state.args = []; });

describe('DiscoverChannels', () => {
  it('filters by category and by a tag tapped on a channel', () => {
    render(<DiscoverChannels query="" chats={[]} translations={en} language="en" onOpenChat={vi.fn()} />);
    expect(last()).toEqual({ q: '', category: null, tag: null });
    expect(screen.getByTestId('channel-category-chip')).toHaveTextContent('Tech');
    fireEvent.click(screen.getByRole('radio', { name: 'Gaming' }));
    expect(last()).toEqual({ q: '', category: 'gaming', tag: null });
    fireEvent.click(screen.getByRole('button', { name: '#systems' }));
    expect(last()).toEqual({ q: '', category: 'gaming', tag: 'systems' });
    fireEvent.click(screen.getByTestId('channel-category-chip'));
    expect(last()).toEqual({ q: '', category: 'tech', tag: 'systems' });
    fireEvent.click(screen.getByTestId('discover-tag-filter'));
    fireEvent.click(screen.getByRole('radio', { name: 'All' }));
    expect(last()).toEqual({ q: '', category: null, tag: null });
  });
});
