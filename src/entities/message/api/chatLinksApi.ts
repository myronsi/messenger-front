import { apiClient } from '@/shared/api/client';
import { messengerApi } from '@/shared/api/baseApi';
import { apiTask, contractData } from '@/shared/api/tasks';
import type { EntityId } from '@/shared/api/entityId';
import type { components } from '@/shared/api/generated/schema';
import { getOfflineDb } from '@/shared/offline';
import type { Message } from '../model/types';

type ApiMessage = components['schemas']['Message'];

export interface ChatLinkItem {
  id: EntityId;
  url: string;
  text: string;
  timestamp: string;
  sender: string;
  senderUsername: string | null;
}

const LINK = /(?:https?:\/\/|www\.)[^\s<>"']+/i;
const LIMIT = 100;

const TRAILING = ').,!?';
const trimTrailing = (value: string) => {
  let end = value.length;
  while (end > 0 && TRAILING.includes(value[end - 1])) end -= 1;
  return value.slice(0, end);
};

const absolute = (found: string) => (/^https?:\/\//i.test(found) ? found : `https://${found}`);

export const findLinks = (text: string) => [...text.matchAll(new RegExp(LINK.source, 'gi'))]
  .map((found) => trimTrailing(found[0])).filter(Boolean).map(absolute);

const firstLink = (text: string) => {
  const match = text.match(LINK)?.[0];
  const found = match ? trimTrailing(match) : '';
  return found ? absolute(found) : null;
};

export const linkItem = (message: ApiMessage): ChatLinkItem | null => {
  const text = (message.content ?? '').trim();
  const url = firstLink(text);
  if (!url) return null;
  return {
    id: message.id, url, text, timestamp: message.created_at,
    sender: message.sender?.display_name ?? '', senderUsername: message.sender?.username ?? null,
  };
};

export const deviceLinkItem = (message: Message): ChatLinkItem | null => {
  const text = (message.decrypted_text ?? '').trim();
  const url = message.is_deleted ? null : firstLink(text);
  if (!url) return null;
  return { id: message.id, url, text, timestamp: message.timestamp, sender: message.sender, senderUsername: message.sender_username ?? null };
};

const deviceLinks = async (chatId: EntityId) => {
  const db = await getOfflineDb();
  if (!db) return [];
  return (await db.linkMessages<Message>(chatId, LIMIT)).map(deviceLinkItem).filter((item): item is ChatLinkItem => !!item);
};

const newestFirst = (a: ChatLinkItem, b: ChatLinkItem) => (String(b.id).padStart(24, '0') < String(a.id).padStart(24, '0') ? -1 : 1);

export const mergeLinks = (server: ChatLinkItem[], device: ChatLinkItem[]) => {
  const byId = new Map(server.map((item) => [String(item.id), item]));
  device.forEach((item) => { if (!byId.has(String(item.id))) byId.set(String(item.id), item); });
  return [...byId.values()].sort(newestFirst).slice(0, LIMIT);
};

export const chatLinksApi = messengerApi.injectEndpoints({
  endpoints: (builder) => ({
    getChatLinks: builder.query<ChatLinkItem[], EntityId>({
      queryFn: async (chatId, { signal }) => {
        const [server, device] = await Promise.all([
          apiTask(async () => contractData(await apiClient.GET('/chats/{chat_id}/media', {
            params: { path: { chat_id: String(chatId) }, query: { kind: 'link', limit: LIMIT } }, signal,
          })).items.map((hit) => linkItem(hit.message)).filter((item): item is ChatLinkItem => !!item)),
          deviceLinks(chatId).catch(() => []),
        ]);
        if (server.error) return device.length ? { data: device } : { error: server.error };
        return { data: mergeLinks(server.data ?? [], device) };
      },
      keepUnusedDataFor: 300,
      providesTags: (result, error, chatId) => [{ type: 'Message', id: `${chatId}-links` }],
    }),
  }),
});

export const { useGetChatLinksQuery } = chatLinksApi;
