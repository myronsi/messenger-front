import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChannelPreview } from './ChannelPreview';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations }) };
});
vi.mock('@/shared/contexts/fileTypesConfig', () => ({ useFileTypes: () => ({ getFileTypeConfig: () => undefined }) }));
vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: (props: { alt?: string }) => <img alt={props.alt} /> }));

const state = vi.hoisted(() => ({ result: {} as Record<string, unknown>, report: vi.fn() }));
vi.mock('@/entities/group', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/entities/group')>(),
  useGetPublicChannelPostsQuery: () => state.result,
}));
vi.mock('@/entities/message', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/entities/message')>(), requestContentReport: state.report,
}));

const raw = (id: string, content: string, fields: Record<string, unknown> = {}) => ({
  id, chat_id: '77', type: 'text', sender: null, content, attachment: null, reply_to: null, forwarded_from: null, reactions: [],
  read_by: [], created_at: `2026-12-03T10:0${id}:00Z`, edited_at: null, is_deleted: false, ...fields,
});
const preview = { chat_id: null, group: { name: 'Rust news', public_name: 'rustnews', description: '', avatar_url: '/c.png', member_count: 40, group_mode: 'channel' as const } };

beforeEach(() => {
  vi.clearAllMocks();
  state.result = { data: [raw('1', 'First post'), raw('2', 'Second post', { signature: 'Anna Berg' })], isLoading: false, isError: false, refetch: vi.fn() };
});

describe('ChannelPreview', () => {
  it('shows the newest posts as the channel, read only, with signatures', () => {
    render(<ChannelPreview preview={preview} name="rustnews" />);
    expect(screen.getAllByTestId('channel-preview-post')).toHaveLength(2);
    expect(screen.getByText('First post')).toBeInTheDocument();
    expect(screen.queryByText('System')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('message-sender-name')[0]).toHaveTextContent('Rust news');
    expect(screen.getByTestId('post-signature')).toHaveTextContent('Anna Berg');
    expect(screen.getByText('Subscribe to read older posts and comments.')).toBeInTheDocument();
  });

  it('reports a post of the channel', () => {
    render(<ChannelPreview preview={preview} name="rustnews" />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Report post' })[1]);
    expect(state.report).toHaveBeenCalledWith({ kind: 'message', chatId: '77', messageId: '2', name: 'Rust news' });
  });

  it('says when the channel has no posts and offers a retry after an error', () => {
    state.result = { data: [], isLoading: false, isError: false, refetch: vi.fn() };
    const { unmount } = render(<ChannelPreview preview={preview} name="rustnews" />);
    expect(screen.getByText('No posts yet.')).toBeInTheDocument();
    unmount();
    const refetch = vi.fn();
    state.result = { data: undefined, isLoading: false, isError: true, refetch };
    render(<ChannelPreview preview={preview} name="rustnews" />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalled();
  });
});
