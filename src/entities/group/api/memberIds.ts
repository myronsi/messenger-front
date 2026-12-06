import { apiClient } from '@/shared/api/client';
import { contractData } from '@/shared/api/tasks';

interface KnownMembers {
  etag: string;
  ids: string[];
}

const known = new Map<string, KnownMembers>();

export const groupMemberIds = async (chatId: string): Promise<string[]> => {
  const cached = known.get(chatId);
  const result = await apiClient.GET('/groups/{chat_id}/member-ids', {
    params: { path: { chat_id: chatId } },
    headers: cached ? { 'If-None-Match': cached.etag } : undefined,
  });
  if (result.response.status === 304 && cached) return cached.ids;
  const ids = contractData(result).user_ids.map(String);
  const etag = result.response.headers.get('ETag');
  if (etag) known.set(chatId, { etag, ids });
  else known.delete(chatId);
  return ids;
};

export const forgetGroupMemberIds = (chatId: string) => {
  known.delete(chatId);
};
