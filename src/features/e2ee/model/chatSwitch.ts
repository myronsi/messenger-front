import { apiClient } from '@/shared/api/client';
import { problemStatus } from '@/shared/api/problem';
import { contractData } from '@/shared/api/tasks';
import { isE2eeOnboardingStopped, isOnboardingClosed } from '@/shared/lib/e2eeOnboarding';
import type { CryptoRuntime } from './cryptoRuntime';
import { keyApi } from './keyApi';
import { readProtection } from './setup';

export type SwitchResult = { kind: 'switched'; encryptedSince: string } | { kind: 'not-ready' } | { kind: 'unavailable' };

export interface SwitchDeps {
  runtime: Pick<CryptoRuntime, 'use' | 'getState'>;
  api: Pick<typeof keyApi, 'getAccountData' | 'getBackup'>;
  encryptChat: (chatId: string) => Promise<string | null>;
  now?: () => number;
}

const DEFAULT_RETRY_AFTER_MS = 60_000;
export const NOT_READY_RETRY_MS = 5 * 60_000;

export class SwitchRateLimited extends Error {
  constructor(readonly retryAfterMs: number) { super('The switch was rate limited.'); }
}

const retryAfterMs = (response: Response) => {
  const seconds = Number(response.headers.get('Retry-After'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_RETRY_AFTER_MS;
};

const blockedUntil = new Map<string, number>();

export const resetSwitchBackoff = () => blockedUntil.clear();

export const postChatEncryption = async (chatId: string) => {
  const result = await apiClient.POST('/chats/{chat_id}/encryption', { params: { path: { chat_id: chatId } } });
  if (result.response.status === 429) throw new SwitchRateLimited(retryAfterMs(result.response));
  return contractData(result).encrypted_since ?? null;
};

export const switchDirectChat = async ({ runtime, api, encryptChat, now = Date.now }: SwitchDeps, chatId: string): Promise<SwitchResult> => {
  if (isE2eeOnboardingStopped() || (blockedUntil.get(chatId) ?? 0) > now()) return { kind: 'not-ready' };
  if (runtime.getState().status !== 'ready') return { kind: 'not-ready' };
  if (await readProtection({ runtime, api }) !== 'on') return { kind: 'not-ready' };
  try {
    const encryptedSince = await encryptChat(chatId);
    blockedUntil.delete(chatId);
    return encryptedSince ? { kind: 'switched', encryptedSince } : { kind: 'not-ready' };
  } catch (error) {
    if (error instanceof SwitchRateLimited) {
      blockedUntil.set(chatId, now() + error.retryAfterMs);
      return { kind: 'not-ready' };
    }
    if (isOnboardingClosed(error)) return { kind: 'not-ready' };
    const status = problemStatus(error);
    if (status === 409) {
      blockedUntil.set(chatId, now() + NOT_READY_RETRY_MS);
      return { kind: 'not-ready' };
    }
    if (status === 501 || status === 404) return { kind: 'unavailable' };
    throw error;
  }
};
