import { apiClient } from '@/shared/api/client';
import { apiTask, contractData } from '@/shared/api/tasks';
import { messengerApi } from '@/shared/api/baseApi';
import type { EntityId } from '@/shared/api/entityId';
import type { components } from '@/shared/api/generated/schema';
import { groupModel, messageModel } from '@/shared/api/goModels';
import type { Message } from '@/entities/message';

type Schema = components['schemas'];
export type CommentSlowMode = Schema['CommentSlowMode'];
export type CommentBan = Schema['GroupBan'];

export const COMMENT_SLOW_MODES: CommentSlowMode[] = [0, 10, 30, 60, 300, 900, 3600];
export const COMMENT_PAGE_SIZE = 30;

export interface CommentPage {
  items: Message[];
  next: string | null;
  earlier: string | null;
}

export type CommentCursor = { after: string } | { around: string } | { before: string };

const chat = (chatId: EntityId) => ({ chat_id: String(chatId) });
const detailsTag = (chatId: EntityId) => ({ type: 'Chat' as const, id: `group-details-${chatId}` });
const bansTag = (chatId: EntityId) => ({ type: 'Chat' as const, id: `comment-bans-${chatId}` });

export const toComment = (message: Schema['Message']) => messageModel(message) as unknown as Message;

export const fetchComments = async (chatId: EntityId, messageId: EntityId, cursor: CommentCursor, signal?: AbortSignal): Promise<CommentPage> => {
  const page = contractData(await apiClient.GET('/chats/{chat_id}/messages/{message_id}/comments', {
    params: { path: { ...chat(chatId), message_id: String(messageId) }, query: { limit: COMMENT_PAGE_SIZE, ...cursor } }, signal,
  }));
  const items = page.items.map(toComment);
  if ('after' in cursor) return { items, next: page.next_cursor ?? null, earlier: null };
  if ('before' in cursor) return { items, next: null, earlier: page.next_cursor ?? null };
  return { items, next: page.prev_cursor ?? null, earlier: page.next_cursor ?? null };
};

export const sendComment = async (chatId: EntityId, postId: EntityId, content: string, replyTo: EntityId | null, clientTempId: string) => toComment(
  contractData(await apiClient.POST('/chats/{chat_id}/messages', {
    params: { path: chat(chatId) },
    body: { client_temp_id: clientTempId, type: 'text', content, thread_root_id: String(postId), reply_to: replyTo == null ? null : String(replyTo) },
  })),
);

export const editComment = async (messageId: EntityId, content: string) => toComment(
  contractData(await apiClient.PATCH('/messages/{message_id}', { params: { path: { message_id: String(messageId) } }, body: { content } })),
);

export const deleteComment = async (messageId: EntityId) => {
  contractData(await apiClient.DELETE('/messages/{message_id}', {
    params: { path: { message_id: String(messageId) }, query: { scope: 'everyone' } },
  }));
};

export const commentsApi = messengerApi.injectEndpoints({
  endpoints: (builder) => ({
    setPostComments: builder.mutation<void, { chatId: EntityId; messageId: EntityId; enabled: boolean }>({
      queryFn: ({ chatId, messageId, enabled }, { signal }) => apiTask(async () => {
        contractData(await apiClient.PUT('/chats/{chat_id}/messages/{message_id}/comments-enabled', {
          params: { path: { ...chat(chatId), message_id: String(messageId) } }, body: { enabled }, signal,
        }));
      }),
    }),
    updateChannelComments: builder.mutation<
      ReturnType<typeof groupModel>, { chatId: EntityId; comments_enabled?: boolean; comment_slow_mode?: CommentSlowMode }
    >({
      queryFn: ({ chatId, ...body }, { signal }) => apiTask(async () => groupModel(contractData(await apiClient.PATCH('/groups/{chat_id}', {
        params: { path: chat(chatId) }, body, signal,
      })))),
      invalidatesTags: (result, error, { chatId }) => (error ? [] : [detailsTag(chatId)]),
    }),
    setCommentNotifications: builder.mutation<void, { chatId: EntityId; enabled: boolean }>({
      queryFn: ({ chatId, enabled }, { signal }) => apiTask(async () => {
        contractData(await apiClient.PUT('/groups/{chat_id}/comment-notifications', { params: { path: chat(chatId) }, body: { enabled }, signal }));
      }),
      invalidatesTags: (result, error, { chatId }) => (error ? [] : [detailsTag(chatId)]),
    }),
    getCommentBans: builder.query<CommentBan[], EntityId>({
      queryFn: (chatId, { signal }) => apiTask(async () => contractData(await apiClient.GET('/groups/{chat_id}/comment-bans', {
        params: { path: chat(chatId), query: { limit: 100 } }, signal,
      })).items),
      providesTags: (result, error, chatId) => [bansTag(chatId)],
    }),
    banCommenter: builder.mutation<void, { chatId: EntityId; userId: EntityId }>({
      queryFn: ({ chatId, userId }, { signal }) => apiTask(async () => {
        contractData(await apiClient.PUT('/groups/{chat_id}/comment-bans/{user_id}', {
          params: { path: { ...chat(chatId), user_id: String(userId) } }, signal,
        }));
      }),
      invalidatesTags: (result, error, { chatId }) => [bansTag(chatId)],
    }),
    unbanCommenter: builder.mutation<void, { chatId: EntityId; userId: EntityId }>({
      queryFn: ({ chatId, userId }, { signal }) => apiTask(async () => {
        contractData(await apiClient.DELETE('/groups/{chat_id}/comment-bans/{user_id}', {
          params: { path: { ...chat(chatId), user_id: String(userId) } }, signal,
        }));
      }),
      invalidatesTags: (result, error, { chatId }) => [bansTag(chatId)],
    }),
  }),
});

export const {
  useSetPostCommentsMutation, useUpdateChannelCommentsMutation, useSetCommentNotificationsMutation,
  useGetCommentBansQuery, useBanCommenterMutation, useUnbanCommenterMutation,
} = commentsApi;
