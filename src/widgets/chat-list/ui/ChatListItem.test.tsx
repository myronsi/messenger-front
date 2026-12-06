import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerEvent } from '@myronsi/messenger-api';
import { LanguageProvider } from '@/shared/contexts/LanguageProvider';
import { applyTypingFrame, clearTypingUsers } from '@/entities/typing';
import { en } from '@/shared/lang/en';
import type { Chat } from '@/entities/message';
import { clearDrafts, writeDraft, writeDraftContext } from '@/shared/lib/drafts';
import { resetE2eeSetupState, setE2eeSetupState } from '@/shared/lib/e2eeSetupState';
import ChatListItem from './ChatListItem';

let snapshot = { preferences: { enabled: true, sound: true, previews: false }, mutes: [] as { chat_id: string; until: string }[] };
vi.mock('@/shared/lib/notifications/api', () => ({
  subscribeNotifications: () => () => undefined,
  notificationSnapshot: () => snapshot,
  muteNotifications: vi.fn(),
}));
vi.mock('@/entities/user', () => ({ useGetUserByIdQuery: (id: unknown) => ({ data: id === '5' ? { display_name: 'Anna' } : undefined }) }));
vi.mock('@/shared/auth/tokenClaims', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/auth/tokenClaims')>(), getTokenSubject: () => 'u1',
}));
vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: (props: { alt?: string }) => <img alt={props.alt} /> }));

const chat = { id: '7', name: 'alice', display_name: 'Alice', type: 'one-on-one', unread_count: 3 } as Chat;
const renderItem = (isContextSelected = false) => render(
  <ChatListItem
    chat={chat} activeChatId="7" isContextSelected={isContextSelected} translations={en} getLastMessagePreview={() => ''} getLastMessageTime={() => ''}
    isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} onClick={vi.fn()} onContextMenu={vi.fn()}
  />,
);

describe('ChatListItem', () => {
  beforeEach(() => { snapshot = { ...snapshot, mutes: [] }; });

  it('keeps the active chat colour while its context menu is open', () => {
    renderItem(true);
    const row = screen.getByTestId('chat-list-item');
    expect(row).toHaveClass('md:bg-primary', 'md:text-primary-foreground');
    expect(row).not.toHaveClass('bg-muted');
    expect(row).toHaveAttribute('data-context-selected', 'true');
  });

  it('keeps the hover accent on another chat while its context menu is open', () => {
    render(
      <ChatListItem
        chat={chat} activeChatId="8" isContextSelected translations={en} getLastMessagePreview={() => ''} getLastMessageTime={() => ''}
        isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} onClick={vi.fn()} onContextMenu={vi.fn()}
      />,
    );
    expect(screen.getByTestId('chat-list-item')).toHaveClass('bg-accent', 'text-accent-foreground');
  });

  it('draws custom emoji in the name of the saved messages chat', () => {
    render(
      <ChatListItem
        chat={{ ...chat, is_saved: true, display_name: 'Myron <a:img_7329:123456789>' } as Chat} activeChatId="8" isContextSelected={false} translations={en}
        getLastMessagePreview={() => ''} getLastMessageTime={() => ''} isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} onClick={vi.fn()} onContextMenu={vi.fn()}
      />,
    );
    const row = screen.getByTestId('chat-list-item');
    expect(screen.getByAltText(':img_7329:')).toBeInTheDocument();
    expect(row).not.toHaveTextContent('<a:');
    expect(row).toHaveTextContent('Myron');
  });

  it('shows the unread count in the accent colour for a normal chat', () => {
    renderItem();
    expect(screen.queryByTestId('chat-muted-icon')).not.toBeInTheDocument();
    expect(screen.getByText('3')).toHaveClass('bg-primary');
  });

  it('shows an @ badge for unread mentions, in the accent colour even when the chat is muted', () => {
    snapshot = { ...snapshot, mutes: [{ chat_id: '7', until: '9999-01-01T00:00:00Z' }] };
    render(
      <ChatListItem
        chat={{ ...chat, type: 'group', unread_mentions_count: 2 } as Chat} activeChatId="8" isContextSelected={false} translations={en}
        getLastMessagePreview={() => ''} getLastMessageTime={() => ''} isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} onClick={vi.fn()} onContextMenu={vi.fn()}
      />,
    );
    const badge = screen.getByRole('img', { name: 'You were mentioned' });
    expect(badge).toHaveTextContent('@');
    expect(badge).toHaveClass('bg-primary');
    expect(screen.getByText('3')).toHaveClass('bg-muted-foreground');
  });

  it('shows no @ badge without unread mentions', () => {
    renderItem();
    expect(screen.queryByTestId('chat-mention-badge')).toBeNull();
  });

  it('marks a muted chat with an icon and a grey unread count', () => {
    snapshot = { ...snapshot, mutes: [{ chat_id: '7', until: '9999-01-01T00:00:00Z' }] };
    renderItem();
    expect(screen.getByTestId('chat-muted-icon')).toBeInTheDocument();
    expect(screen.getByText('3')).toHaveClass('bg-muted-foreground');
    expect(screen.getByText('3')).not.toHaveClass('bg-primary');
  });
});

describe('ChatListItem layout', () => {
  const base = { getLastMessagePreview: () => 'Hello there', getLastMessageTime: () => '09:30', onClick: vi.fn(), onContextMenu: vi.fn(), translations: en };
  const message = { id: '1', sender_id: '5', sender_name: 'Anna', content: 'Hello there', type: 'message' as const, timestamp: 't' };

  it('names the sender in groups and shows a group icon instead of a text label', () => {
    render(<ChatListItem {...base} chat={{ id: '9', name: 'team', display_name: 'Team', type: 'group', last_message: message } as Chat}
      isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} />);
    expect(screen.getByText('Anna:', { exact: false })).toBeInTheDocument();
    expect(screen.getByLabelText(en.group)).toBeInTheDocument();
    expect(screen.queryByText(`(${en.group})`)).not.toBeInTheDocument();
  });

  it('marks a channel with a channel icon and hides typing in it', () => {
    applyTypingFrame({ type: 'typing', event_id: '1', chat_id: '12', data: { user_id: '5', is_typing: true, action: 'typing' } } as ServerEvent);
    render(<ChatListItem {...base} chat={{ id: '12', name: 'news', display_name: 'News', type: 'group', group_mode: 'channel', last_message: message } as Chat}
      isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} />);
    expect(screen.getByTestId('chat-channel-icon')).toHaveAccessibleName(en.channels.channel);
    expect(screen.queryByLabelText(en.group)).not.toBeInTheDocument();
    expect(screen.getByText('Hello there')).toBeInTheDocument();
    clearTypingUsers();
  });

  it('shows an unsigned channel post without a System sender', () => {
    const unsigned = { ...message, sender_id: '0', sender_name: 'System' };
    render(<ChatListItem {...base} chat={{ id: '12', name: 'news', display_name: 'News', type: 'group', group_mode: 'channel', last_message: unsigned } as Chat}
      isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} />);
    expect(screen.queryByText('System:', { exact: false })).not.toBeInTheDocument();
    expect(screen.getByText('Hello there')).toBeInTheDocument();
  });

  it('shows a system event in grey italics without a sender or read ticks', () => {
    const event = { ...message, sender_id: '1', system_event: { kind: 'member_added' as const, actor_name: 'You', target_name: 'Bob' } };
    render(<ChatListItem {...base} getLastMessagePreview={() => 'You added Bob'}
      chat={{ id: '9', name: 'team', display_name: 'Team', type: 'group', unread_count: 2, last_message: event } as Chat}
      isOwnLastMessage={() => true} isOwnLastMessageRead={() => true} />);
    const preview = screen.getByTestId('chat-system-preview');
    expect(preview).toHaveTextContent('You added Bob');
    expect(preview).toHaveClass('italic');
    expect(preview.parentElement).toHaveClass('text-muted-foreground');
    expect(screen.queryByText(`${en.replyFromYou}:`, { exact: false })).not.toBeInTheDocument();
    expect(screen.queryByTitle(en.messageRead)).not.toBeInTheDocument();
  });

  it('puts a call icon in front of call events and marks missed calls in red', () => {
    const call = (outcome: 'completed' | 'missed', actorId: string) => ({
      ...message, system_event: { kind: 'call' as const, actor_id: actorId, actor_name: 'Anna', call: { call_id: 'c', kind: 'direct' as const, outcome, duration_seconds: 5 } },
    });
    const own = (lastMessage?: { system_event?: { actor_id?: unknown } } | null) => lastMessage?.system_event?.actor_id === '1';
    const { unmount } = render(<ChatListItem {...base} chat={{ id: '9', name: 'anna', type: 'one-on-one', last_message: call('missed', '5') } as Chat}
      isOwnLastMessage={own} isOwnLastMessageRead={() => false} />);
    expect(screen.getByTestId('chat-call-icon')).toHaveAttribute('data-alert', 'true');
    expect(screen.getByTestId('chat-call-icon')).toHaveClass('text-destructive');
    unmount();
    render(<ChatListItem {...base} chat={{ id: '9', name: 'anna', type: 'one-on-one', last_message: call('completed', '1') } as Chat}
      isOwnLastMessage={own} isOwnLastMessageRead={() => false} />);
    expect(screen.getByTestId('chat-call-icon')).not.toHaveAttribute('data-alert');
    expect(screen.getByTestId('chat-system-preview')).toContainElement(screen.getByTestId('chat-call-icon'));
  });

  it('shows an empty chat in grey italics', () => {
    render(<ChatListItem {...base} getLastMessagePreview={() => en.noMessagesYet} chat={{ ...chat, last_message: undefined } as Chat}
      isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} />);
    expect(screen.getByTestId('chat-system-preview')).toHaveTextContent(en.noMessagesYet);
    expect(screen.getByTestId('chat-system-preview')).toHaveClass('italic');
    expect(screen.getByTestId('chat-system-preview').parentElement).toHaveClass('text-muted-foreground');
  });

  it('marks sticker and media labels in italics but keeps typed text and captions plain', () => {
    const sticker = { ...message, content: '😍', sticker: { emoji: '😍', image_url: '/s' } };
    const { rerender } = render(<ChatListItem {...base} getLastMessagePreview={() => '😍 Sticker'} chat={{ ...chat, last_message: sticker } as Chat}
      isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} />);
    expect(screen.getByTestId('chat-label-preview')).toHaveClass('italic');
    rerender(<ChatListItem {...base} getLastMessagePreview={() => '😍 Sticker'} chat={{ ...chat, last_message: { ...message, content: '😍 Sticker' } } as Chat}
      isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} />);
    expect(screen.queryByTestId('chat-label-preview')).not.toBeInTheDocument();
    const captioned = { ...message, type: 'file' as const, content: { file_name: 'a.png', file_type: 'image', file_url: '/a', caption: 'Sunset' } };
    rerender(<ChatListItem {...base} getLastMessagePreview={() => 'Sunset'} chat={{ ...chat, last_message: captioned } as Chat}
      isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} />);
    expect(screen.queryByTestId('chat-label-preview')).not.toBeInTheDocument();
  });

  it('shows the presence dot only for online contacts and no sender prefix in direct chats', () => {
    const { rerender } = render(<ChatListItem {...base} chat={{ ...chat, unread_count: 0, is_online: false, last_message: message }}
      isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} />);
    expect(screen.queryByTestId('chat-online-dot')).not.toBeInTheDocument();
    expect(screen.queryByText('Anna:', { exact: false })).not.toBeInTheDocument();
    rerender(<ChatListItem {...base} chat={{ ...chat, unread_count: 0, is_online: true, is_pinned: true, last_message: message }}
      isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} />);
    expect(screen.getByTestId('chat-online-dot')).toBeInTheDocument();
    expect(screen.getByLabelText(en.pinned)).toBeInTheDocument();
  });
});

describe('ChatListItem typing status', () => {
  const base = { getLastMessagePreview: () => 'Hello there', getLastMessageTime: () => '09:30', onClick: vi.fn(), onContextMenu: vi.fn(), translations: en,
    isOwnLastMessage: () => false, isOwnLastMessageRead: () => false };
  const typing = (chatId: string, isTyping = true) => ({
    type: 'typing', event_id: '1', chat_id: chatId, data: { user_id: '5', is_typing: isTyping, action: 'typing' },
  }) as ServerEvent;

  it('replaces the preview with the typing status and brings it back', () => {
    localStorage.setItem('language', 'en');
    render(<LanguageProvider><ChatListItem {...base} chat={{ id: '9', name: 'team', display_name: 'Team', type: 'group' } as Chat} /></LanguageProvider>);
    expect(screen.getByText('Hello there')).toBeInTheDocument();
    act(() => applyTypingFrame(typing('9')));
    expect(screen.getByTestId('typing-label')).toHaveTextContent('Anna is typing…');
    expect(screen.getByTestId('typing-label')).toHaveClass('text-primary');
    expect(screen.queryByText('Hello there')).not.toBeInTheDocument();
    act(() => applyTypingFrame(typing('9', false)));
    expect(screen.getByText('Hello there')).toBeInTheDocument();
    act(() => clearTypingUsers());
  });
});

describe('ChatListItem draft', () => {
  const base = { getLastMessagePreview: () => 'Hello there', getLastMessageTime: () => '09:30', onClick: vi.fn(), onContextMenu: vi.fn(), translations: en,
    isOwnLastMessage: () => false, isOwnLastMessageRead: () => false };

  it('shows the draft of a chat in place of the last message and follows changes to it', () => {
    const own = { ...chat, last_message: { id: '1', content: 'Hello there', timestamp: '2026-11-11T09:30:00Z' } } as Chat;
    render(<ChatListItem {...base} chat={own} activeChatId="8" isOwnLastMessage={() => true} />);
    expect(screen.getByText('Hello there')).toBeInTheDocument();
    expect(screen.getByText('09:30')).toBeInTheDocument();
    expect(screen.getByTitle(en.messageSent)).toBeInTheDocument();
    act(() => writeDraft('u1:chat:7', `See you
at noon`));
    expect(screen.getByTestId('chat-draft-preview')).toHaveTextContent('Draft: See you at noon');
    expect(screen.getByText(en.chatDraftPrefix)).toHaveClass('text-destructive');
    expect(screen.queryByText('Hello there')).not.toBeInTheDocument();
    expect(screen.queryByText('09:30')).not.toBeInTheDocument();
    expect(screen.queryByTitle(en.messageSent)).not.toBeInTheDocument();
    act(() => writeDraft('u1:chat:7', '  '));
    expect(screen.queryByTestId('chat-draft-preview')).not.toBeInTheDocument();
    expect(screen.getByText('Hello there')).toBeInTheDocument();
    expect(screen.getByText('09:30')).toBeInTheDocument();
  });

  it('keeps the draft the chat was left with while it is open, until it is sent', () => {
    act(() => writeDraft('u1:chat:7', 'Left here'));
    const { rerender } = render(<ChatListItem {...base} chat={chat} activeChatId="7" />);
    expect(screen.getByTestId('chat-draft-preview')).toHaveTextContent('Draft: Left here');
    act(() => writeDraft('u1:chat:7', 'Left here and more'));
    expect(screen.getByTestId('chat-draft-preview')).toHaveTextContent('Draft: Left here');
    act(() => writeDraft('u1:chat:7', ''));
    expect(screen.queryByTestId('chat-draft-preview')).not.toBeInTheDocument();
    rerender(<ChatListItem {...base} chat={chat} activeChatId="8" />);
    expect(screen.queryByTestId('chat-draft-preview')).not.toBeInTheDocument();
  });

  it('shows a draft typed in the open chat only after leaving it', () => {
    const { rerender } = render(<ChatListItem {...base} chat={chat} activeChatId="7" />);
    act(() => writeDraft('u1:chat:7', 'New thought'));
    expect(screen.queryByTestId('chat-draft-preview')).not.toBeInTheDocument();
    rerender(<ChatListItem {...base} chat={chat} activeChatId="8" />);
    expect(screen.getByTestId('chat-draft-preview')).toHaveTextContent('Draft: New thought');
    act(() => clearDrafts());
    expect(screen.queryByTestId('chat-draft-preview')).not.toBeInTheDocument();
  });

  it('shows an unfinished edit as Edit:', () => {
    act(() => writeDraftContext('u1:chat:7', { kind: 'edit', message: { id: '1' }, text: 'fixed text' }));
    render(<ChatListItem {...base} chat={chat} activeChatId="8" />);
    expect(screen.getByTestId('chat-draft-preview')).toHaveTextContent('Edit: fixed text');
    act(() => clearDrafts());
  });

  it('asks a member without setup to set up encryption for an encrypted group', () => {
    const group = { ...chat, type: 'group', encrypted_since: '2026-12-01T00:00:00Z' } as Chat;
    const item = (next: Chat) => <ChatListItem chat={next} activeChatId="8" isContextSelected={false} translations={en} getLastMessagePreview={() => ''}
      getLastMessageTime={() => ''} isOwnLastMessage={() => false} isOwnLastMessageRead={() => false} onClick={vi.fn()} onContextMenu={vi.fn()} />;
    const { rerender } = render(item(group));
    expect(screen.queryByTestId('chat-setup-badge')).not.toBeInTheDocument();
    act(() => setE2eeSetupState('needed'));
    expect(screen.getByTestId('chat-setup-badge')).toHaveTextContent('Set up encryption');
    rerender(item({ ...group, encrypted_until: '2026-12-02T00:00:00Z' }));
    expect(screen.queryByTestId('chat-setup-badge')).not.toBeInTheDocument();
    rerender(item(group));
    act(() => setE2eeSetupState('done'));
    expect(screen.queryByTestId('chat-setup-badge')).not.toBeInTheDocument();
    act(() => resetE2eeSetupState());
  });
});
