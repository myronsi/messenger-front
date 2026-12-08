import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import type { Message } from '@/entities/message';
import ContextMenu from './ContextMenu';

vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ translations: en, language: 'en' }) }));
vi.mock('@/shared/api/goSocket', () => ({ isGoApi: () => true }));
vi.mock('@/entities/sticker', () => ({ makeStickerFrom: vi.fn() }));
vi.mock('@/entities/message', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/message')>()),
  useDeleteMessageForMeMutation: () => [vi.fn()],
  useGetPinnedMessagesQuery: () => ({ data: undefined }),
}));

const sent: Message = { id: '10', sender: 'Anna', content: 'Meeting at 5', timestamp: '2026-11-21T10:00:00Z', type: 'message', read_by: [], is_own: true };
const sending: Message = { ...sent, id: '-1796666533340', client_temp_id: '-1796666533340' };

const renderMenu = (message: Message, onForward = vi.fn()) => {
  render(
    <ContextMenu ref={createRef<HTMLDivElement>()} contextMenu={{ x: 10, y: 10, messageId: message.id, isMine: true }} messages={[message]} token=""
      chatId="5" userId="1" setContextMenu={vi.fn()} setEditingMessage={vi.fn()} setMessageInput={vi.fn()} setReplyTo={vi.fn()} setModal={vi.fn()}
      wsRef={{ current: null }} isClosing={false} onClose={vi.fn()} reactionMenu={{ message, x: 0, y: 0 }} setReactionMenu={vi.fn()}
      messageInputRef={{ current: null }} onReply={vi.fn()} onForward={onForward} />,
  );
  return onForward;
};

describe('ContextMenu forward entry', () => {
  it('forwards a message the server has stored', () => {
    const onForward = renderMenu(sent);
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    expect(onForward).toHaveBeenCalledWith(sent);
  });

  it('offers no Forward while the message is still sending', () => {
    renderMenu(sending);
    expect(screen.queryByRole('button', { name: 'Forward' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reply' })).toBeInTheDocument();
  });
});
