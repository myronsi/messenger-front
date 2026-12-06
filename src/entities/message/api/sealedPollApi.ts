import { apiClient } from '@/shared/api/client';
import { contractData } from '@/shared/api/tasks';
import type { EntityId } from '@/shared/api/entityId';
import type { components } from '@/shared/api/generated/schema';
import type { SealedPoll } from '../model/richTypes';

export type SealedVotesPage = components['schemas']['SealedVotesPage'];

const pollPath = (chatId: EntityId, messageId: EntityId) => ({ chat_id: String(chatId), message_id: String(messageId) });

export const voteSealedPoll = async (chatId: EntityId, messageId: EntityId, ciphertext: string | null): Promise<SealedPoll> =>
  contractData(await apiClient.PUT('/chats/{chat_id}/messages/{message_id}/poll/sealed-vote', {
    params: { path: pollPath(chatId, messageId) }, body: { ciphertext },
  }));

export const fetchSealedVotes = async (chatId: EntityId, messageId: EntityId, after: number): Promise<SealedVotesPage> =>
  contractData(await apiClient.GET('/chats/{chat_id}/messages/{message_id}/poll/sealed-votes', {
    params: { path: pollPath(chatId, messageId), query: after > 0 ? { after } : {} },
  }));
