import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { replyPreviewModel } from '@/shared/api/goModels';
import { en } from '@/shared/lang/en';
import type { ChatLastMessage, Message } from '../model/types';
import { useChatFormatters } from '../model/chatFormatters';
import ReplyPreview from './ReplyPreview';

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'quoted-ct', session_id: 's', sender_key: 'k', device_id: 'D' };
const history = vi.hoisted(() => vi.fn());
const known = vi.hoisted(() => new Map<string, string>());
vi.mock('../api/historyPage', () => ({ fetchHistoryPage: history }));
vi.mock('../api/offlineHistory', () => ({ localHistoryPage: async () => null }));
vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ translations: en, language: 'en' }) }));
vi.mock('@/shared/contexts/fileTypesConfig', () => ({ useFileTypes: () => ({ getFileTypeConfig: () => undefined }) }));
vi.mock('@/shared/lib/encryptedText', async (original) => {
  const actual = await original<typeof import('@/shared/lib/encryptedText')>();
  const state = (read: { envelope: { ciphertext: string } } | null) => (read?.envelope.ciphertext === 'quoted-ct'
    ? { kind: 'text' as const, text: 'the quoted secret', confirmed: true } : { kind: 'reading' as const });
  return {
    ...actual,
    useEnvelopeText: (read: { envelope: { ciphertext: string } } | null) => (read ? state(read) : null),
    envelopeText: state,
    textAt: (chatId: string, messageId: string) => {
      const text = known.get(`${chatId}|${messageId}`);
      return text ? { kind: 'text' as const, text, confirmed: true } : null;
    },
  };
});

const preview = (extra: Record<string, unknown> = {}) => ({
  id: '90', type: 'text' as const, sender: { id: '2', username: 'anna', display_name: 'Anna' }, content: null, attachment: null, is_deleted: false, ...extra,
});

describe('quotes and chat-list entries of encrypted messages (L15, L77, L78)', () => {
  it('drops the deprecated envelope from reply previews and marks them for loading by id', () => {
    const withEnvelope = replyPreviewModel(preview({ encrypted: envelope }) as never);
    const without = replyPreviewModel(preview() as never);

    expect(withEnvelope).not.toHaveProperty('encrypted');
    expect(withEnvelope.sealed_reply).toBe(true);
    expect(without.sealed_reply).toBe(true);
    expect(replyPreviewModel(preview({ content: 'plain hello' }) as never).sealed_reply).toBe(false);
    expect(replyPreviewModel(preview({ is_deleted: true }) as never).sealed_reply).toBe(false);
  });

  it('shows "Encrypted message" until the quoted message is loaded by id, then its decrypted text', async () => {
    history.mockResolvedValue({ data: { history: [{ id: '90', chat_id: '7', sender_id: '2', sender: 'Anna', type: 'message', content: '', timestamp: 't', encrypted: envelope, read_by: [] }] } });
    const quoted = { ...replyPreviewModel(preview() as never), chat_id: '7' } as unknown as Message;

    render(<ReplyPreview replyMessage={quoted} isMine={false} />);

    expect(screen.getByTestId('reply-preview')).toHaveTextContent('Encrypted message');
    await waitFor(() => expect(screen.getByTestId('reply-preview')).toHaveTextContent('the quoted secret'));
    expect(history).toHaveBeenCalledWith({ chatId: '7', limit: 3, aroundId: '90' });
  });

  it('shows "Encrypted message" for a chat-list entry over 3 KiB until the message is on the device', () => {
    const { result } = renderHook(() => useChatFormatters('1'));
    const last = {
      id: '500', chat_id: '7', sender_id: '2', sender_name: 'Anna', type: 'message', content: '', timestamp: '2026-12-06T10:00:00Z',
      encrypted: null, encrypted_truncated: true,
    } as unknown as ChatLastMessage;

    expect(result.current.getLastMessagePreview(last)).toBe('Encrypted message');
    known.set('7|500', 'a long story');
    expect(result.current.getLastMessagePreview(last)).toBe('a long story');
  });
});
