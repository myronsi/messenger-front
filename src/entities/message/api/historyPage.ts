import { apiClient } from '@/shared/api/client';
import { contractQuery } from '@/shared/api/queryResult';
import { messageModel } from '@/shared/api/goModels';
import { forgetEncryptedTexts } from '@/shared/lib/encryptedText';
import type { HistoryArgs } from './offlineHistory';

export const fetchHistoryPage = ({ chatId, limit = 50, beforeId, afterId, aroundId }: HistoryArgs, signal?: AbortSignal) => contractQuery(async () => {
  const response = await apiClient.GET('/chats/{chat_id}/messages', {
    params: { path: { chat_id: String(chatId) }, query: {
      limit, ...(beforeId ? { before: String(beforeId) } : {}),
      ...(afterId ? { after: String(afterId) } : {}), ...(aroundId ? { around: String(aroundId) } : {}),
    } }, signal,
  });
  const data = response.data;
  const deleted = data?.items.filter((item) => item.is_deleted || item.removed_by_moderation).map((item) => item.id) ?? [];
  if (deleted.length) forgetEncryptedTexts(String(chatId), deleted);
  return { ...response, data: data ? {
    history: data.items.map(messageModel), has_more: Boolean(data.next_cursor),
    has_more_before: Boolean(afterId ? data.prev_cursor : data.next_cursor),
    has_more_after: Boolean(afterId ? data.next_cursor : data.prev_cursor),
    next_before_id: (afterId ? data.prev_cursor : data.next_cursor) ?? null,
    next_after_id: (afterId ? data.next_cursor : data.prev_cursor) ?? null,
  } : undefined };
});
