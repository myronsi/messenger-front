import { apiClient } from '@/shared/api/client';
import type { components } from '@/shared/api/generated/schema';
import { problemCode } from '@/shared/api/problem';
import { contractData } from '@/shared/api/tasks';

export type EncryptionPreview = components['schemas']['EncryptionPreview'];
export type RefusalReason = NonNullable<EncryptionPreview['reason']>;

const REASONS: readonly RefusalReason[] = ['limit_reached', 'chat_public', 'e2ee_not_ready', 'conflict'];

export const refusalOf = (error: unknown): RefusalReason | null => {
  const code = problemCode(error);
  if (!code) return null;
  return (REASONS as readonly string[]).includes(code) ? code as RefusalReason : 'conflict';
};

export const previewGroupEncryption = async (chatId: string) => contractData(
  await apiClient.GET('/chats/{chat_id}/encryption/preview', { params: { path: { chat_id: chatId } } }),
);

export const turnOnGroupEncryption = async (chatId: string) => contractData(
  await apiClient.POST('/chats/{chat_id}/encryption', { params: { path: { chat_id: chatId } } }),
);

export const switchToLargeGroup = async (chatId: string) => contractData(
  await apiClient.POST('/groups/{chat_id}/encryption/disable', { params: { path: { chat_id: chatId } } }),
);
