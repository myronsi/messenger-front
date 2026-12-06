import { configureStore } from '@reduxjs/toolkit';
import { describe, expect, it, vi } from 'vitest';
import { messengerApi } from '@/shared/api/baseApi';
import { importApi } from './importApi';

const mocks = vi.hoisted(() => ({ get: vi.fn(), load: vi.fn(async () => undefined) }));
vi.mock('@/shared/api/client', () => ({ apiClient: { GET: (...args: unknown[]) => mocks.get(...args) } }));
vi.mock('../model/importHeaders', () => ({ loadImportHeaders: (...args: unknown[]) => mocks.load(...(args as [])) }));

describe('chat imports', () => {
  it('loads the headers of the imports it lists, so their sender names can be read', async () => {
    const items = [{ id: '9', state: 'done', header_message_id: '500', senders: [] }];
    mocks.get.mockResolvedValue({ data: { items }, response: new Response(null, { status: 200 }) });
    const store = configureStore({
      reducer: { [messengerApi.reducerPath]: messengerApi.reducer },
      middleware: (getDefault) => getDefault().concat(messengerApi.middleware),
    });
    const query = store.dispatch(importApi.endpoints.getChatImports.initiate('7'));
    await query;
    await vi.waitFor(() => expect(mocks.load).toHaveBeenCalledWith('7', items));
    query.unsubscribe();
  });
});
