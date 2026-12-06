import { apiClient } from '@/shared/api/client';
import { apiTask, contractData } from '@/shared/api/tasks';
import { messengerApi } from '@/shared/api/baseApi';
import type { EntityId } from '@/shared/api/entityId';
import type { components } from '@/shared/api/generated/schema';
import { groupModel } from '@/shared/api/goModels';

type Schema = components['schemas'];
export type ChannelSettingsPatch = Pick<Schema['UpdateGroupRequest'], 'category' | 'tags' | 'sensitive' | 'recommendable' | 'sign_posts' | 'history_for_link_joins'>;

const detailsTag = (chatId: EntityId) => ({ type: 'Chat' as const, id: `group-details-${chatId}` });

export const channelSettingsApi = messengerApi.injectEndpoints({
  endpoints: (builder) => ({
    updateChannelSettings: builder.mutation<ReturnType<typeof groupModel>, { chatId: EntityId } & ChannelSettingsPatch>({
      queryFn: ({ chatId, ...body }, { signal }) => apiTask(async () => groupModel(contractData(await apiClient.PATCH('/groups/{chat_id}', {
        params: { path: { chat_id: String(chatId) } }, body, signal,
      })))),
      invalidatesTags: (result, error, { chatId }) => (error ? [] : [detailsTag(chatId)]),
    }),
  }),
});

export const { useUpdateChannelSettingsMutation } = channelSettingsApi;
