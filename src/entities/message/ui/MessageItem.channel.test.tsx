import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import type { Message } from '../model/types';
import MessageItem from './MessageItem';

vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ translations: en, language: 'en' }) }));
vi.mock('@/shared/contexts/fileTypesConfig', () => ({ useFileTypes: () => ({ getFileTypeConfig: () => undefined }) }));
vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: (props: { alt?: string; src?: string }) => <img alt={props.alt} src={props.src} /> }));

const post = (fields: Partial<Message> = {}): Message => ({
  id: '5', sender: 'Rust news', content: 'Launch day', timestamp: '2026-12-03T10:00:00Z', type: 'message', read_by: [],
  avatar_url: '/channel.png', posted_as_channel: true, ...fields,
});

const show = (message: Message, onAvatarClick = vi.fn()) => render(
  <MessageItem
    message={message} prevMessage={null} nextMessage={null} replyMessage={undefined} userId="1" isGroup isImage={false} isMobile={false}
    showNewMessagesMarker={false} nextShowsNewMessagesMarker={false} translations={en} interlocutorDeleted={false} isHighlighted={false}
    isContextHighlighted={false} messageRefs={{ current: {} }} firstUnreadMarkerRef={{ current: null }} getFormattedDateLabel={() => '3 Dec'}
    getMessageTime={() => '10:00'} isOwnMessage={(item) => item.sender_id === '1'} getFileTypeConfig={() => undefined}
    renderMessageContent={(item) => item.content as string} onPlayAudio={vi.fn()} onMessageClick={vi.fn()}
    onClick={vi.fn()} onAvatarClick={onAvatarClick} onReplyClick={vi.fn()} setTempHighlightedMessageId={vi.fn()} wsRef={{ current: null }}
  />,
);

describe('MessageItem in a channel', () => {
  it('shows an unsigned post with the channel name and avatar instead of System, without a profile link', () => {
    const onAvatarClick = vi.fn();
    show(post(), onAvatarClick);
    expect(screen.getByTestId('message-sender-name')).toHaveTextContent('Rust news');
    expect(screen.queryByText('System')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Rust news' })).toHaveAttribute('src', expect.stringContaining('/channel.png'));
    fireEvent.click(screen.getByTestId('message-sender-name'));
    expect(onAvatarClick).not.toHaveBeenCalled();
    expect(screen.queryByTestId('post-signature')).not.toBeInTheDocument();
  });

  it('shows the signature of a signed post', () => {
    show(post({ sender_id: '4', signature: 'Anna Berg' }));
    expect(screen.getByTestId('post-signature')).toHaveTextContent('Anna Berg');
    expect(screen.getByTestId('message-sender-name')).toHaveTextContent('Rust news');
  });

  it('keeps a member name clickable in a group', () => {
    const onAvatarClick = vi.fn();
    show(post({ posted_as_channel: false, sender: 'Bob', sender_username: 'bob', sender_id: '4' }), onAvatarClick);
    fireEvent.click(screen.getByTestId('message-sender-name'));
    expect(onAvatarClick).toHaveBeenCalledWith('bob');
  });
});
