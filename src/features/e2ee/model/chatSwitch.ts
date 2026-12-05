import { apiClient } from '@/shared/api/client';
import { problemStatus } from '@/shared/api/problem';
import { contractData } from '@/shared/api/tasks';
import type { CryptoRuntime } from './cryptoRuntime';
import { keyApi } from './keyApi';
import { readProtection } from './setup';

export type SwitchResult = { kind: 'switched'; encryptedSince: string } | { kind: 'not-ready' } | { kind: 'unavailable' };

export interface SwitchDeps {
  runtime: Pick<CryptoRuntime, 'use' | 'getState'>;
  api: Pick<typeof keyApi, 'getAccountData' | 'getBackup'>;
  encryptChat: (chatId: string) => Promise<string | null>;
}

export const postChatEncryption = async (chatId: string) => {
  const chat = contractData(await apiClient.POST('/chats/{chat_id}/encryption', { params: { path: { chat_id: chatId } } }));
  return chat.encrypted_since ?? null;
};

export const switchDirectChat = async ({ runtime, api, encryptChat }: SwitchDeps, chatId: string): Promise<SwitchResult> => {
  if (runtime.getState().status !== 'ready') return { kind: 'not-ready' };
  if (await readProtection({ runtime, api }) !== 'on') return { kind: 'not-ready' };
  try {
    const encryptedSince = await encryptChat(chatId);
    return encryptedSince ? { kind: 'switched', encryptedSince } : { kind: 'not-ready' };
  } catch (error) {
    const status = problemStatus(error);
    if (status === 409) return { kind: 'not-ready' };
    if (status === 501 || status === 404) return { kind: 'unavailable' };
    throw error;
  }
};
