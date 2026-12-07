import { beforeEach, expect, it, vi } from 'vitest';
import { forgetEncryptedChat, forgetEncryptedTexts, wipeDecryptedTexts } from '@/shared/lib/encryptedText';
import { deriveOfflineKeys } from './cipher';
import { memoryBackend } from './memoryBackend';
import { createOfflineDb, type OfflineDb } from './offlineDb';

const state = vi.hoisted(() => ({ db: null as OfflineDb | null, pages: [] as unknown[] }));

vi.mock('@/shared/api/client', () => ({
  apiClient: {
    GET: vi.fn(async () => {
      const data = state.pages.shift() ?? { changes: [], next_cursor: '99', has_more: false, reset_required: false };
      return { data, response: new Response(null, { status: 200 }) };
    }),
  },
}));
vi.mock('./offlineSession', () => ({ getOfflineDb: async () => state.db, setOfflineCursorInit: () => undefined }));
vi.mock('@/shared/lib/encryptedText', () => ({
  forgetEncryptedChat: vi.fn(), forgetEncryptedTexts: vi.fn(), wipeDecryptedTexts: vi.fn(async () => undefined),
}));

const { syncOfflineChanges } = await import('./offlineSync');

beforeEach(async () => {
  vi.clearAllMocks();
  state.db = createOfflineDb(memoryBackend(), await deriveOfflineKeys('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8'));
  await state.db.setCursor('10');
});

it('wipes the decrypted texts when the server cannot tell what changed', async () => {
  state.pages = [{ changes: [], next_cursor: '500', has_more: false, reset_required: true }];

  await syncOfflineChanges();

  expect(wipeDecryptedTexts).toHaveBeenCalledTimes(1);
});

it('forgets the decrypted texts of messages deleted or cleared while away', async () => {
  state.pages = [{
    changes: [
      { type: 'message_deleted', chat_id: '1', message_id: '42' },
      { type: 'history_cleared', chat_id: '2', before_message_id: '100', scope: 'me' },
    ],
    next_cursor: '11', has_more: false, reset_required: false,
  }];

  await syncOfflineChanges();

  expect(forgetEncryptedTexts).toHaveBeenCalledWith('1', ['42']);
  expect(forgetEncryptedChat).toHaveBeenCalledWith('2', '100');
  expect(wipeDecryptedTexts).not.toHaveBeenCalled();
});
