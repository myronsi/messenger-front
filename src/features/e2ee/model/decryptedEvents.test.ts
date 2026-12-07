import type { ServerEvent } from '@myronsi/messenger-api';
import { beforeEach, expect, it, vi } from 'vitest';
import { forgetEncryptedChat, forgetEncryptedTexts } from '@/shared/lib/encryptedText';
import { forgetDecryptedFor } from './decryptedEvents';

vi.mock('@/shared/lib/encryptedText', () => ({ forgetEncryptedChat: vi.fn(), forgetEncryptedTexts: vi.fn() }));

const event = (value: unknown) => value as ServerEvent;

beforeEach(() => vi.clearAllMocks());

it('forgets the kept text of an edited or deleted message in any chat', () => {
  forgetDecryptedFor(event({ type: 'edit', chat_id: '7', data: { message: { id: '42' } } }));
  forgetDecryptedFor(event({ type: 'delete', chat_id: '8', data: { message_id: '43', removed_by_moderation: true } }));

  expect(forgetEncryptedTexts).toHaveBeenNthCalledWith(1, '7', ['42']);
  expect(forgetEncryptedTexts).toHaveBeenNthCalledWith(2, '8', ['43']);
});

it('forgets the kept texts of cleared history and deleted chats', () => {
  forgetDecryptedFor(event({ type: 'history_cleared', chat_id: '7', data: { before_message_id: '40' } }));
  forgetDecryptedFor(event({ type: 'chat_deleted', chat_id: '9', data: {} }));
  forgetDecryptedFor(event({ type: 'message', chat_id: '7', data: {} }));

  expect(forgetEncryptedChat).toHaveBeenNthCalledWith(1, '7', '40');
  expect(forgetEncryptedChat).toHaveBeenNthCalledWith(2, '9');
  expect(forgetEncryptedTexts).not.toHaveBeenCalled();
});
