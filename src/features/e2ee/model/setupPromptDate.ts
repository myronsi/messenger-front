import { apiClient } from '@/shared/api/client';
import { contractData } from '@/shared/api/tasks';

export interface PromptDateApi {
  read: () => Promise<string | null>;
  mark: (at: string) => Promise<string | null>;
}

const clientSettingsApi: PromptDateApi = {
  read: async () => contractData(await apiClient.GET('/me/client-settings')).e2ee_setup_prompted_at ?? null,
  mark: async (at) => contractData(await apiClient.PATCH('/me/client-settings', { body: { e2ee_setup_prompted_at: at } })).e2ee_setup_prompted_at ?? null,
};

const timeOf = (value: string | null) => {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : null;
};

export const firstSetupPrompt = async (api: PromptDateApi = clientSettingsApi, now = Date.now()) => (
  timeOf(await api.read()) ?? timeOf(await api.mark(new Date(now).toISOString())) ?? now
);
