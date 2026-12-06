import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import { MessageChatContext } from '../model/messageChat';
import { closeDeleteOlder, useDeleteOlderRequest } from '../model/olderHistoryRequest';
import type { SystemEventInfo } from '../model/types';
import SystemMessageLine from './SystemMessageLine';

vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ language: 'en', translations: en }) }));

const line = { kind: 'encryption_enabled' } as SystemEventInfo;
const isMe = () => false;

const Requested = () => <output data-testid="requested">{useDeleteOlderRequest() ?? ''}</output>;

const setup = (hasOlder: boolean, inChat = true) => render(
  <MessageChatContext.Provider value={inChat ? '7' : undefined}>
    <SystemMessageLine event={line} isMe={isMe} hasOlder={hasOlder} />
    <Requested />
  </MessageChatContext.Provider>,
);

describe('encryption line', () => {
  afterEach(() => closeDeleteOlder());

  it('says the older messages are not encrypted and offers to delete them', () => {
    setup(true);
    expect(screen.getByTestId('system-message')).toHaveTextContent('Messages above this line are not end-to-end encrypted.');
    fireEvent.click(screen.getByRole('button', { name: 'Delete older messages' }));
    expect(screen.getByTestId('requested')).toHaveTextContent('7');
  });

  it('says the chat is encrypted when nothing is above the line', () => {
    setup(false);
    expect(screen.getByTestId('system-message')).toHaveTextContent('Messages are end-to-end encrypted.');
    expect(screen.queryByRole('button', { name: 'Delete older messages' })).not.toBeInTheDocument();
  });

  it('changes the text at once when the older messages go away', () => {
    const view = setup(true);
    view.rerender(
      <MessageChatContext.Provider value="7"><SystemMessageLine event={line} isMe={isMe} hasOlder={false} /></MessageChatContext.Provider>,
    );
    expect(screen.getByTestId('system-message')).toHaveTextContent('Messages are end-to-end encrypted.');
    expect(screen.queryByRole('button', { name: 'Delete older messages' })).not.toBeInTheDocument();
  });

  it('offers no action outside a chat', () => {
    setup(true, false);
    expect(screen.getByTestId('system-message')).toHaveTextContent('Messages above this line are not end-to-end encrypted.');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
