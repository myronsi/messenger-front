import { directChatsSnapshot, groupChatsSnapshot, rememberChatSnapshot } from '@/shared/api/chatSnapshots';
import { apiClient } from '@/shared/api/client';
import { groupByIdKey, withStoredFallback } from '@/shared/api/offlineStore';
import { apiTask, collectPages, contractData } from '@/shared/api/tasks';
import { getAccessToken, subscribeToAccessToken } from '@/shared/auth/session';
import { hasSessionChanged } from '@/shared/auth/tokenClaims';
import { listChats, rememberChatList, resolveUsername } from '@/shared/api/users';
import { directChatModel, groupChatModel, groupModel, userModel } from '@/shared/api/goModels';
import type { components } from '@/shared/api/generated/schema';

const groupMemberModel = ({ user, role, joined_at }: components['schemas']['GroupMember']) => ({ ...userModel(user), role, joined_at });
import type { EntityId } from '@/shared/api/entityId';
import { messengerApi } from '@/shared/api/baseApi';
import type { ApprovalRequestInboxResponse, CreateChatArgs, CreateChatResponse, GroupChatResponse, GroupRoleLog, MarkChatReadRequest, MarkChatReadResponse, OneOnOneChatResponse, RawGroupDetails } from '../model/types';

// Both list endpoints project the same paginated server response. Share only
// concurrent reads so invalidation and reconnect still fetch fresh data.
let inFlight: { token: string | null; promise: ReturnType<typeof listChats> } | undefined;
function loadChatList() {
  const token = getAccessToken();
  if (inFlight?.token === token) return inFlight.promise;
  const controller = new AbortController();
  const unsubscribe = subscribeToAccessToken(next => {
    if (!next || (token && hasSessionChanged(token, next))) {
      controller.abort();
    }
  });
  const promise = listChats(controller.signal).finally(() => {
    unsubscribe();
    if (inFlight?.promise === promise) inFlight = undefined;
  });
  inFlight = { token, promise };
  rememberChatList(promise);
  return promise;
}

export const chatApi = messengerApi.injectEndpoints({
  endpoints: (builder) => ({
    getOneOnOneChats: builder.query<OneOnOneChatResponse, string>({
      queryFn: () => apiTask(async () => ({ chats: (await loadChatList()).filter(chat => chat.type === 'direct').map(directChatModel) })),
      onQueryStarted: (_, { queryFulfilled }) => rememberChatSnapshot(directChatsSnapshot, queryFulfilled),
      providesTags: ['Chat'],
    }),

    getGroupChats: builder.query<GroupChatResponse, string>({
      queryFn: () => apiTask(async () => ({ groups: (await loadChatList()).filter(chat => chat.type === 'group').map(groupChatModel) })),
      onQueryStarted: (_, { queryFulfilled }) => rememberChatSnapshot(groupChatsSnapshot, queryFulfilled),
      providesTags: ['Chat'],
    }),

    getGroupDetails: builder.query<RawGroupDetails, EntityId>({
      queryFn: (id, { signal }) => apiTask(() => withStoredFallback(groupByIdKey(String(id)), async () => (
        groupModel(contractData(await apiClient.GET('/groups/{chat_id}', { params: { path: { chat_id: String(id) } }, signal })))
      ))),
      keepUnusedDataFor: 300,
      providesTags: (result, error, chatId) => [{ type: 'Chat', id: `group-details-${chatId}` }],
    }),

    getGroupMembers: builder.query<{ members: ReturnType<typeof groupMemberModel>[]; total: number }, { chatId: EntityId; q: string }>({
      queryFn: ({ chatId, q }, { signal }) => apiTask(async () => {
        const page = contractData(await apiClient.GET('/groups/{chat_id}/participants', {
          params: { path: { chat_id: String(chatId) }, query: { limit: 100, ...(q.trim() ? { q: q.trim() } : {}) } }, signal,
        }));
        return { members: page.items.map(groupMemberModel), total: page.total };
      }),
      keepUnusedDataFor: 60,
      providesTags: (result, error, { chatId }) => [{ type: 'Chat', id: `group-members-${chatId}` }],
    }),

    getGroupMembersPage: builder.query<
      { members: ReturnType<typeof groupMemberModel>[]; total: number; nextCursor: string | null },
      { chatId: EntityId; q: string; after: string }
    >({
      queryFn: ({ chatId, q, after }, { signal }) => apiTask(async () => {
        const page = contractData(await apiClient.GET('/groups/{chat_id}/participants', {
          params: { path: { chat_id: String(chatId) }, query: { limit: 50, ...(q.trim() ? { q: q.trim() } : {}), ...(after ? { after } : {}) } }, signal,
        }));
        return { members: page.items.map(groupMemberModel), total: page.total, nextCursor: page.next_cursor ?? null };
      }),
      keepUnusedDataFor: 60,
      providesTags: (result, error, { chatId }) => [{ type: 'Chat', id: `group-members-${chatId}` }],
    }),

    getGroupRoleLog: builder.query<GroupRoleLog, EntityId>({
      queryFn: (id, { signal }) => apiTask(async () => contractData(await apiClient.GET('/groups/{chat_id}/role-log', { params: { path: { chat_id: String(id) } }, signal }))),
      providesTags: (result, error, chatId) => [{ type: 'Chat', id: `group-role-log-${chatId}` }],
    }),

    createChat: builder.mutation<CreateChatResponse, CreateChatArgs>({
      queryFn: ({ user2, initial_message, initial_encrypted }, { signal }) => apiTask(async () => {
        const user = await resolveUsername(user2, signal);
        const result = await apiClient.POST('/chats', { body: { user_id: user.id, initial_message, initial_encrypted }, signal });
        const data = contractData(result);
        if (result.response.status !== 202) {
          const chat = data as components['schemas']['Chat'];
          return { message: 'Chat created', chat_id: chat.id, user_id: user.id, encrypted: !!chat.encrypted_since };
        }
        const request = data as components['schemas']['ApprovalRequest'];
        return {
          message: 'Approval required', approval_required: true, request_id: request.id, user_id: user.id, reserved_chat_id: request.chat_id,
          already_pending: !!(request.preview || request.preview_encrypted),
        };
      }),
      invalidatesTags: ['Chat', 'Request'],
    }),

    getApprovalRequestInbox: builder.query<ApprovalRequestInboxResponse, void>({
      queryFn: (_, { signal }) => apiTask(async () => {
        const requests = await collectPages(async after => contractData(await apiClient.GET('/requests', {
          params: { query: { limit: 100, ...(after ? { after } : {}) } }, signal,
        })));
        return {
          requests: requests.map(item => ({ ...item, requester: userModel(item.requester), message_text: item.preview || undefined })),
          unread_count: requests.length,
        };
      }),
      providesTags: ['Request'],
    }),

    approveApprovalRequest: builder.mutation<{ message: string; chat_id?: EntityId }, EntityId>({
      queryFn: (id, { signal }) => apiTask(async () => ({ message: 'Approved', chat_id: contractData(await apiClient.POST('/requests/{request_id}/approve', { params: { path: { request_id: String(id) } }, signal })).id })),
      invalidatesTags: ['Request', 'Chat', 'Message'],
    }),

    rejectApprovalRequest: builder.mutation<{ message: string }, EntityId>({
      queryFn: (id, { signal }) => apiTask(async () => { contractData(await apiClient.POST('/requests/{request_id}/reject', { params: { path: { request_id: String(id) } }, signal })); return { message: 'Success' }; }),
      invalidatesTags: ['Request'],
    }),

    deleteChat: builder.mutation<void, { chatId: EntityId; scope: 'me' | 'everyone' }>({
      queryFn: ({ chatId, scope }, { signal }) => apiTask(async () => {
        contractData(await apiClient.DELETE('/chats/{chat_id}', { params: { path: { chat_id: String(chatId) }, query: { scope } }, signal }));
      }),
      invalidatesTags: ['Chat'],
    }),

    clearChatHistory: builder.mutation<void, { chatId: EntityId; scope: 'me' | 'everyone'; upTo?: 'newest' | 'encryption' }>({
      queryFn: ({ chatId, scope, upTo }, { signal }) => apiTask(async () => {
        const body = { scope, up_to: upTo ?? 'newest' as const };
        contractData(await apiClient.POST('/chats/{chat_id}/clear', { params: { path: { chat_id: String(chatId) } }, body, signal }));
      }),
      invalidatesTags: ['Chat', 'Message'],
    }),

    setChatPinned: builder.mutation<{ chat_id: EntityId; is_pinned: boolean }, { chatId: EntityId; pinned: boolean }>({
      queryFn: ({ chatId, pinned }, { signal }) => apiTask(async () => {
        const params = { path: { chat_id: String(chatId) } };
        contractData(pinned ? await apiClient.PUT('/chats/{chat_id}/pin', { params, signal }) : await apiClient.DELETE('/chats/{chat_id}/pin', { params, signal }));
        return { chat_id: chatId, is_pinned: pinned };
      }),
      invalidatesTags: ['Chat'],
    }),

    setChatArchived: builder.mutation<void, { chatId: EntityId; archived: boolean }>({
      queryFn: ({ chatId, archived }, { signal }) => apiTask(async () => {
        const params = { path: { chat_id: String(chatId) } };
        contractData(archived ? await apiClient.PUT('/chats/{chat_id}/archive', { params, signal }) : await apiClient.DELETE('/chats/{chat_id}/archive', { params, signal }));
      }),
      invalidatesTags: ['Chat'],
    }),

    acceptChatRequest: builder.mutation<void, EntityId>({
      queryFn: (chatId, { signal }) => apiTask(async () => {
        contractData(await apiClient.POST('/chats/{chat_id}/accept', { params: { path: { chat_id: String(chatId) } }, signal }));
      }),
      invalidatesTags: ['Chat'],
    }),

    reorderPinnedChats: builder.mutation<void, EntityId[]>({
      queryFn: (ids, { signal }) => apiTask(async () => {
        contractData(await apiClient.PUT('/chats/pins/order', { body: { chat_ids: ids.map(String) }, signal }));
      }),
      invalidatesTags: ['Chat'],
    }),

    markChatRead: builder.mutation<MarkChatReadResponse, MarkChatReadRequest>({
      queryFn: ({ chatId, messageIds = [], markAll = false }, { signal }) => apiTask(async () => {
        const params = { path: { chat_id: String(chatId) } };
        const ids = markAll ? contractData(await apiClient.GET('/chats/{chat_id}/messages', { params: { ...params, query: { limit: 1 } }, signal })).items.map(item => item.id) : messageIds.map(String);
        let unread = 0;
        if (ids.length) {
          const newest = ids.reduce((a, b) => BigInt(a) > BigInt(b) ? a : b);
          unread = contractData(await apiClient.POST('/chats/{chat_id}/read', { params, body: { message_id: newest }, signal })).unread_count;
        }
        return { chat_id: chatId, read_message_ids: ids, unread_count: unread, first_unread_message_id: null, read_at: new Date().toISOString() };
      }),
      onQueryStarted: async ({ chatId }, { dispatch, getState, queryFulfilled }) => {
        const result = await queryFulfilled.catch(() => undefined);
        if (!result) return;
        if (result.data.unread_count > 0) {
          dispatch(chatApi.util.invalidateTags([{ type: 'Chat', id: 'LIST' }]));
          return;
        }
        const id = String(chatId);
        const state = getState() as Parameters<typeof chatApi.util.selectCachedArgsForQuery>[0];
        for (const arg of chatApi.util.selectCachedArgsForQuery(state, 'getOneOnOneChats')) {
          dispatch(chatApi.util.updateQueryData('getOneOnOneChats', arg, (draft) => {
            const chat = draft.chats.find((item) => String(item.id) === id);
            if (chat) Object.assign(chat, { unread_count: 0, first_unread_message_id: null });
          }));
        }
        for (const arg of chatApi.util.selectCachedArgsForQuery(state, 'getGroupChats')) {
          dispatch(chatApi.util.updateQueryData('getGroupChats', arg, (draft) => {
            const group = draft.groups.find((item) => String(item.chat_id) === id);
            if (group) Object.assign(group, { unread_count: 0, unread_mentions_count: 0, first_unread_message_id: null });
          }));
        }
      },
    }),
  }),
});

export const {
  useGetOneOnOneChatsQuery,
  useGetGroupChatsQuery,
  useGetGroupDetailsQuery,
  useGetGroupRoleLogQuery,
  useCreateChatMutation,
  useGetApprovalRequestInboxQuery,
  useApproveApprovalRequestMutation,
  useRejectApprovalRequestMutation,
  useDeleteChatMutation,
  useSetChatPinnedMutation,
  useSetChatArchivedMutation,
  useAcceptChatRequestMutation,
  useGetGroupMembersQuery,
  useGetGroupMembersPageQuery,
  useClearChatHistoryMutation,
  useReorderPinnedChatsMutation,
  useMarkChatReadMutation,
} = chatApi;
