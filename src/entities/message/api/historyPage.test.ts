import { beforeEach, expect, it, vi } from 'vitest';
import { forgetEncryptedTexts } from '@/shared/lib/encryptedText';
import { fetchHistoryPage } from './historyPage';

const state = vi.hoisted(() => ({ items: [] as unknown[] }));

vi.mock('@/shared/api/client', () => ({
  apiClient: {
    GET: vi.fn(async () => ({ data: { items: state.items, next_cursor: null, prev_cursor: null }, response: new Response(null, { status: 200 }) })),
  },
}));
vi.mock('@/shared/api/goModels', () => ({ messageModel: (item: unknown) => item }));
vi.mock('@/shared/lib/encryptedText', () => ({ forgetEncryptedTexts: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

it('forgets the kept decrypted text of messages that history now shows as deleted or removed', async () => {
  state.items = [
    { id: '1', is_deleted: false },
    { id: '2', is_deleted: true },
    { id: '3', is_deleted: false, removed_by_moderation: true },
  ];

  await fetchHistoryPage({ chatId: '7' });

  expect(forgetEncryptedTexts).toHaveBeenCalledWith('7', ['2', '3']);
});

it('forgets nothing when no message is deleted', async () => {
  state.items = [{ id: '1', is_deleted: false }];

  await fetchHistoryPage({ chatId: '7' });

  expect(forgetEncryptedTexts).not.toHaveBeenCalled();
});
