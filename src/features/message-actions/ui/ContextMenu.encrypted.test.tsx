import { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import { envelopeOf, type Message } from '@/entities/message';
import { encryptText, readEnvelope, resetEncryptedTextCache, setEncryptedTextProvider } from '@/shared/lib/encryptedText';
import ContextMenu from './ContextMenu';

vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ translations: en, language: 'en' }) }));
vi.mock('@/shared/api/goSocket', () => ({ isGoApi: () => true }));
vi.mock('@/entities/sticker', () => ({ makeStickerFrom: vi.fn() }));
const reported = vi.hoisted(() => [] as unknown[]);
vi.mock('@/entities/message', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/message')>()),
  requestContentReport: (request: unknown) => { reported.push(request); },
  useDeleteMessageForMeMutation: () => [vi.fn()],
  useGetPinnedMessagesQuery: () => ({ data: { items: [], next_cursor: null, count: 0 } }),
}));

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'cipher', session_id: 's', sender_key: 'k', device_id: 'd' };
const plain: Message = { id: '10', sender: 'Anna', sender_id: '1', chat_id: '5', content: 'before the switch', timestamp: '2026-12-05T10:00:00Z', type: 'message', read_by: [] };
const sealed: Message = { ...plain, id: '11', content: null as unknown as string, encrypted: envelope };

const renderMenu = (message: Message, encryptedChat: boolean, isMine = true) => render(
  <ContextMenu ref={createRef<HTMLDivElement>()} contextMenu={{ x: 10, y: 10, messageId: message.id, isMine }} messages={[message]} token=""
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

  it('offers forward but not edit for a message from before the switch', () => {
    renderMenu(plain, true);
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forward' })).toBeInTheDocument();
  });

  it('offers edit and forward for its own encrypted text', async () => {
    setEncryptedTextProvider({ ownUserId: () => '1', encrypt: async () => ({ envelope, frankingKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', frankingCommitment: 'c' }), read: async () => ({ kind: 'waiting' }), subscribe: () => () => undefined });
    await encryptText({ chatId: '5', memberIds: ['2'], body: 'secret' });
    renderMenu(sealed, true);
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forward' })).toBeInTheDocument();
  });

  it('reports a stamped message with its text, and one without a stamp or with a wrong commitment as not verifiable', async () => {
    const franking = { commitment: 'c', tag: 't', key_id: 'k' };
    const theirs = { ...sealed, sender_id: '2', is_own: false };
    setEncryptedTextProvider({
      ownUserId: () => '1', encrypt: async () => { throw new Error('unused'); }, subscribe: () => () => undefined,
      read: async ({ messageId }) => ({ kind: 'text', text: 'hi', confirmed: true, frankingKey: 'A'.repeat(43), frankingCommitment: messageId === '14' ? 'other' : 'c' }),
    });
    const stamped = { ...theirs, id: '12', franking };
    const unstamped = { ...theirs, id: '13' };
    const bad = { ...theirs, id: '14', encrypted: { ...envelope, ciphertext: 'other' }, franking };
    for (const item of [stamped, unstamped, bad]) await readEnvelope(envelopeOf(item)!);

    renderMenu(stamped, true, false);
    expect(screen.queryByRole('button', { name: 'Report (not verifiable)' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    expect(reported.pop()).toEqual({
      kind: 'message', chatId: '5', messageId: '12', name: 'Anna', franked: [{ message_id: '12', text: 'hi', franking_key: 'A'.repeat(43) }],
    });
    cleanup();
    for (const item of [unstamped, bad]) {
      renderMenu(item, true, false);
      expect(screen.queryByRole('button', { name: 'Report' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Report (not verifiable)' }));
      expect(reported.pop()).toEqual({ kind: 'message', chatId: '5', messageId: item.id, name: 'Anna', unverifiable: true });
      cleanup();
    }
  });
});

