import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import type { Message } from '@/entities/message';
import { encryptText, resetEncryptedTextCache, setEncryptedTextProvider } from '@/shared/lib/encryptedText';
import ContextMenu from './ContextMenu';

vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ translations: en, language: 'en' }) }));
vi.mock('@/shared/api/goSocket', () => ({ isGoApi: () => true }));
vi.mock('@/entities/sticker', () => ({ makeStickerFrom: vi.fn() }));
vi.mock('@/entities/message', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/message')>()),
  useDeleteMessageForMeMutation: () => [vi.fn()],
  useGetPinnedMessagesQuery: () => ({ data: { items: [], next_cursor: null, count: 0 } }),
}));

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'cipher', session_id: 's', sender_key: 'k', device_id: 'd' };
const plain: Message = { id: '10', sender: 'Anna', sender_id: '1', chat_id: '5', content: 'before the switch', timestamp: '2026-12-05T10:00:00Z', type: 'message', read_by: [] };
const sealed: Message = { ...plain, id: '11', content: null as unknown as string, encrypted: envelope };

const renderMenu = (message: Message, encryptedChat: boolean) => render(
  <ContextMenu ref={createRef<HTMLDivElement>()} contextMenu={{ x: 10, y: 10, messageId: message.id, isMine: true }} messages={[message]} token=""
    chatId="5" userId="1" setContextMenu={vi.fn()} setEditingMessage={vi.fn()} setMessageInput={vi.fn()} setReplyTo={vi.fn()} setModal={vi.fn()}
    wsRef={{ current: null }} isClosing={false} onClose={vi.fn()} reactionMenu={{ message, x: 0, y: 0 }} setReactionMenu={vi.fn()}
    messageInputRef={{ current: null }} onReply={vi.fn()} onForward={vi.fn()} encryptedChat={encryptedChat} />,
);

afterEach(() => {
  setEncryptedTextProvider(null);
  resetEncryptedTextCache();
});

describe('ContextMenu in an encrypted chat', () => {
  it('offers edit and forward for a plain message in a plain chat', () => {
    renderMenu(plain, false);
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forward' })).toBeInTheDocument();
  });

  it('offers neither for a message from before the switch', () => {
    renderMenu(plain, true);
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Forward' })).not.toBeInTheDocument();
  });

  it('offers edit but not forward for its own encrypted text', async () => {
    setEncryptedTextProvider({ ownUserId: () => '1', encrypt: async () => ({ envelope, frankingKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', frankingCommitment: 'c' }), read: async () => ({ kind: 'waiting' }), subscribe: () => () => undefined });
    await encryptText({ chatId: '5', memberIds: ['2'], body: 'secret' });
    renderMenu(sealed, true);
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Forward' })).not.toBeInTheDocument();
  });
});
