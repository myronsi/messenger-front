import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import type { Translations } from '@/shared/contexts/LanguageContext';
import type { Message } from '../model/types';
import { PostCommentsButton } from './PostCommentsButton';
import { showsCommentsButton } from '../model/postComments';

const post = (extra: Partial<Message>): Message => ({
  id: '10', sender: 'News', content: 'hi', timestamp: 't', type: 'message', read_by: [], comment_count: 0, comments_enabled: true, ...extra,
});

describe('showsCommentsButton', () => {
  it('shows on channel posts, also with no comments yet', () => {
    expect(showsCommentsButton(post({}))).toBe(true);
    expect(showsCommentsButton(post({ comment_count: 4, comments_enabled: false }))).toBe(true);
  });

  it('hides when comments are off and there are none, outside channels, on deleted posts and on comments', () => {
    expect(showsCommentsButton(post({ comments_enabled: false }))).toBe(false);
    expect(showsCommentsButton(post({}), true)).toBe(false);
    expect(showsCommentsButton(post({ comment_count: null }))).toBe(false);
    expect(showsCommentsButton(post({ is_deleted: true }))).toBe(false);
    expect(showsCommentsButton(post({ thread_root_id: '1' }))).toBe(false);
  });
});

describe('PostCommentsButton', () => {
  it('says how many comments there are and opens the thread without opening the message menu', () => {
    const onOpen = vi.fn();
    const onRow = vi.fn();
    const t = en as Translations;
    const { rerender } = render(<div onClick={onRow}><PostCommentsButton count={1284} isMine={false} translations={t} onOpen={onOpen} /></div>);
    fireEvent.click(screen.getByTestId('post-comments-button'));
    expect(screen.getByTestId('post-comments-button')).toHaveTextContent('1.2K comments');
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onRow).not.toHaveBeenCalled();
    rerender(<PostCommentsButton count={0} isMine translations={en as Translations} onOpen={onOpen} />);
    expect(screen.getByTestId('post-comments-button')).toHaveTextContent('Leave a comment');
  });
});
