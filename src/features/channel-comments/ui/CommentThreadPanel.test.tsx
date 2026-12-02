import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '@/entities/message';
import { ContractProblem } from '@/shared/api/tasks';
import { CommentThreadPanel, type CommentThreadPanelProps } from './CommentThreadPanel';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations }) };
});
vi.mock('@/shared/ui/sonner', () => ({ toast: vi.fn() }));
vi.mock('@/shared/api/realtime', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/api/realtime')>(),
  realtime: { sendIfOpen: vi.fn(() => true), subscribe: vi.fn(() => () => undefined) },
}));

const api = vi.hoisted(() => ({
  fetchComments: vi.fn(),
  sendComment: vi.fn(),
  editComment: vi.fn(),
  deleteComment: vi.fn(),
  ban: vi.fn(),
}));
vi.mock('../api/commentsApi', () => ({
  fetchComments: api.fetchComments,
  sendComment: api.sendComment,
  editComment: api.editComment,
  deleteComment: api.deleteComment,
  toComment: (message: Message) => message,
  useBanCommenterMutation: () => [api.ban],
}));

const comment = (id: string, extra: Partial<Message> = {}): Message => ({
  id, sender: `User ${id}`, sender_id: `u${id}`, content: `comment ${id}`, timestamp: '2026-12-01T10:00:00Z', type: 'message', read_by: [],
  thread_root_id: '100', parent_id: null, comment_count: 0, ...extra,
});

const post = { id: '100', sender: 'News', content: 'Big launch today', timestamp: '2026-12-01T09:00:00Z', type: 'message', read_by: [],
  comment_count: 3, comments_enabled: true } as Message;

const renderPanel = (props: Partial<CommentThreadPanelProps> = {}) => render(
  <CommentThreadPanel chatId="42" postId="100" post={post} currentUserId="me" role="member" channelCommentsEnabled slowMode={30}
    onClose={vi.fn()} {...props} />,
);

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchComments.mockImplementation((_chat: string, parent: string) => Promise.resolve(parent === '100'
    ? { items: [comment('1', { comment_count: 2 }), comment('5', { sender_id: 'me', sender: 'Me' })], next: null, earlier: null }
    : { items: [comment('2', { parent_id: '1' }), comment('3', { parent_id: '1', reply_to: '2', reply_preview: comment('2') })], next: null, earlier: null }));
});

describe('CommentThreadPanel', () => {
  it('shows the post and its comments, and opens the replies of a comment one level in', async () => {
    renderPanel();
    expect(screen.getByTestId('comment-thread-post')).toHaveTextContent('Big launch today');
    expect(screen.getByText('3 comments')).toBeInTheDocument();
    await screen.findByText('comment 1');
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 replies' }));
    await screen.findByText('comment 3');
    expect(api.fetchComments).toHaveBeenLastCalledWith('42', '1', { after: '1' }, expect.any(AbortSignal));
    const replies = screen.getByTestId('comment-replies');
    expect(within(replies).getAllByTestId('comment')).toHaveLength(2);
    expect(within(replies).getByTestId('comment-quote')).toHaveTextContent('User 2');
    fireEvent.click(screen.getByRole('button', { name: 'Hide replies' }));
    expect(screen.queryByText('comment 3')).not.toBeInTheDocument();
  });

  it('replies to a comment with reply_to and counts it on the post', async () => {
    const onCountChange = vi.fn();
    api.sendComment.mockResolvedValue(comment('9', { parent_id: '1', reply_to: '1', sender_id: 'me' }));
    renderPanel({ onCountChange });
    await screen.findByText('comment 1');
    fireEvent.click(screen.getAllByRole('button', { name: 'Reply' })[0]);
    expect(screen.getByText('Replying to User 1')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Write a comment…'), { target: { value: 'nice' } });
    fireEvent.keyDown(screen.getByLabelText('Write a comment…'), { key: 'Enter' });
    await waitFor(() => expect(api.sendComment).toHaveBeenCalledWith('42', '100', 'nice', '1', expect.any(String)));
    await waitFor(() => expect(onCountChange).toHaveBeenCalledWith('100', 1));
    expect(screen.queryByText('Replying to User 1')).not.toBeInTheDocument();
  });

  it('explains slow mode and a ban', async () => {
    renderPanel();
    await screen.findByText('comment 1');
    const box = screen.getByLabelText('Write a comment…');
    api.sendComment.mockRejectedValueOnce(new ContractProblem(429, { code: 'rate_limited' }));
    fireEvent.change(box, { target: { value: 'again' } });
    fireEvent.submit(screen.getByTestId('comment-composer'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Slow mode is on: you can comment once every 30 s.');
    api.sendComment.mockRejectedValueOnce(new ContractProblem(403, { code: 'forbidden' }));
    fireEvent.submit(screen.getByTestId('comment-composer'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("You can't comment in this channel."));
  });

  it('hides the composer when comments are off for the post', async () => {
    renderPanel({ post: { ...post, comments_enabled: false } });
    await screen.findByText('comment 1');
    expect(screen.queryByTestId('comment-composer')).not.toBeInTheDocument();
    expect(screen.getByTestId('comments-closed')).toHaveTextContent('Comments are turned off for this post.');
    expect(screen.queryByRole('button', { name: 'Reply' })).not.toBeInTheDocument();
  });

  it('gives moderators a ban action and members only their own comment actions', async () => {
    api.ban.mockReturnValue({ unwrap: () => Promise.resolve() });
    const view = renderPanel({ role: 'moderator' });
    await screen.findByText('comment 1');
    const first = screen.getAllByTestId('comment')[0];
    fireEvent.keyDown(within(first).getByTestId('comment-menu'), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Ban from commenting' }));
    await waitFor(() => expect(api.ban).toHaveBeenCalledWith({ chatId: '42', userId: 'u1' }));
    view.unmount();

    renderPanel({ role: 'member' });
    await screen.findByText('comment 1');
    const [others, mine] = screen.getAllByTestId('comment');
    expect(within(others).queryByTestId('comment-menu')).not.toBeInTheDocument();
    expect(within(mine).getByTestId('comment-menu')).toBeInTheDocument();
  });
});
