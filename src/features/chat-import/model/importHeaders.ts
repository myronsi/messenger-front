import { hasImportNames } from '@/entities/message';
import { apiClient } from '@/shared/api/client';
import type { EntityId } from '@/shared/api/entityId';
import { onAccountCleared } from '@/shared/auth/accountStorage';
import { envelopeText } from '@/shared/lib/encryptedText';
import type { ChatImport } from '../api/importTypes';

const asked = new Set<string>();

onAccountCleared(() => asked.clear());

const fetchHeader = async (chatId: string, messageId: string) => {
  const { data, error } = await apiClient.GET('/chats/{chat_id}/messages', {
    params: { path: { chat_id: chatId }, query: { around: messageId, limit: 1 } },
  });
  if (error || !data) throw error ?? new Error('No header page');
  return data.items.find((item) => String(item.id) === messageId) ?? null;
};

const loadHeader = async (chatId: string, chatImport: Pick<ChatImport, 'id' | 'header_message_id'>) => {
  const messageId = chatImport.header_message_id == null ? null : String(chatImport.header_message_id);
  if (!messageId || hasImportNames(chatImport.id)) return;
  const place = `${chatId}|${messageId}`;
  if (asked.has(place)) return;
  asked.add(place);
  const message = await fetchHeader(chatId, messageId).catch(() => {
    asked.delete(place);
    return null;
  });
  if (!message?.encrypted || !message.sender || message.is_deleted) return;
  envelopeText({ chatId, senderId: String(message.sender.id), messageId, sentAt: message.created_at, envelope: message.encrypted });
};

export const loadImportHeaders = async (chatId: EntityId, imports: readonly Pick<ChatImport, 'id' | 'header_message_id'>[]) => {
  await Promise.all(imports.map((chatImport) => loadHeader(String(chatId), chatImport)));
};
