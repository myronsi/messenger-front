import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Message } from '@/entities/message';
import { en } from '@/shared/lang/en';
import { MessageList } from '@/features/message-list';

vi.mock('@/entities/emoji', async () => (await import('@/test/emojiMock')).emojiEntityMock());
vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ translations: en, language: 'en' }) }));
vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: () => <img alt="" /> }));
vi.mock('@/entities/message/model/useChatGalleryEntries', () => ({ useChatGalleryEntries: () => [] }));

const at = '2026-12-07T10:00:00Z';
const text = (id: string): Message => ({ id, sender: 'bob', sender_id: '2', content: `message ${id}`, timestamp: at, type: 'message', read_by: [] });
const system = (id: string, kind: string): Message => ({ ...text(id), content: '', system_event: { kind } as Message['system_event'] });
const noop = () => undefined;

const renderList = (messages: Message[], encrypted: boolean, hasMoreMessages = false) => render(
  <MessageList
    encrypted={encrypted} hasMoreMessages={hasMoreMessages}
    messages={messages} username="me" userId="1" interlocutorDeleted={false} onMessageClick={noop} onAvatarClick={noop}
    highlightedMessageId={null} getFormattedDateLabel={() => 'Today'} getMessageTime={() => '10:00'} renderMessageContent={(message) => String(message.content)}
    messageRefs={{ current: {} }} onReplyClick={noop} wsRef={{ current: null }} onOpenReactionMenu={noop} tempHighlightedMessageId={null}
    setTempHighlightedMessageId={noop}
  />,
);

const lines = () => screen.queryAllByTestId('system-message').map((line) => line.getAttribute('data-encryption-line'));

describe('encryption notice in the message list', () => {
  it('starts a chat that was encrypted from its first message with the notice', () => {
    renderList([text('1'), text('2')], true);
    expect(lines()).toEqual(['start']);
    expect(screen.getByRole('link', { name: 'Learn more' })).toBeInTheDocument();
  });

  it('shows no notice in a plain chat or before the start of the history is loaded', () => {
    renderList([text('1')], false);
    expect(lines()).toEqual([]);
    renderList([text('1')], true, true);
    expect(lines()).toEqual([]);
  });

  it('turns the switch line of a group created encrypted into the notice, and keeps the switch line of a switched chat', () => {
    renderList([system('1', 'group_created'), system('2', 'encryption_enabled'), text('3')], true);
    expect(lines()).toEqual([null, 'start']);
  });

  it('keeps one line at the switch point of a chat switched later', () => {
    renderList([text('1'), system('2', 'member_joined'), system('3', 'encryption_enabled'), text('4')], true);
    expect(lines()).toEqual([null, 'older']);
  });
});
