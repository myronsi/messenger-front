import { configureStore } from '@reduxjs/toolkit';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ request: vi.fn(), local: vi.fn() }));
vi.mock('./offlineHistory', () => ({
  forgetHistory: vi.fn(), isUnreachable: (error?: { status?: unknown }) => error?.status === 'FETCH_ERROR', localHistoryPage: vi.fn(),
  localSearch: (...args: unknown[]) => mocks.local(...args), storeHistory: vi.fn(), useLocalHistoryPage: vi.fn(),
}));
vi.mock('@/shared/api/baseApi', async () => {
  const { createApi } = await import('@reduxjs/toolkit/query/react');
  return { messengerApi: createApi({
    reducerPath: 'testApi', baseQuery: mocks.request, tagTypes: ['User', 'Chat', 'Message', 'Avatar', 'Auth', 'Privacy'], endpoints: () => ({}),
  }) };
});

const { messageApi } = await import('./messageApi');

const store = () => configureStore({
  reducer: { [messageApi.reducerPath]: messageApi.reducer },
  middleware: (getDefault) => getDefault().concat(messageApi.middleware),
});
const found = { results: [{ id: '5', sender: 'Ann', content: '', decrypted_text: 'Weltmeister', timestamp: 't', type: 'message' }] };

afterEach(() => vi.clearAllMocks());

describe('chat search', () => {
  it('answers an encrypted chat from the device only, even online', async () => {
    mocks.local.mockResolvedValue(found);
    const result = await store().dispatch(messageApi.endpoints.searchChatMessages.initiate({ chatId: '3', query: 'meister', onDevice: true }));
    expect(result.data).toEqual({ ...found, on_device: true });
    expect(mocks.local).toHaveBeenCalledWith('3', 'meister');
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('asks the server for a plain chat and falls back to the device only without a connection', async () => {
    mocks.request.mockResolvedValueOnce({ data: { results: [] } });
    const online = await store().dispatch(messageApi.endpoints.searchChatMessages.initiate({ chatId: '4', query: 'trip' }));
    expect(online.data).toEqual({ results: [] });
    expect(mocks.local).not.toHaveBeenCalled();

    mocks.request.mockResolvedValueOnce({ error: { status: 'FETCH_ERROR' } });
    mocks.local.mockResolvedValue(found);
    const offline = await store().dispatch(messageApi.endpoints.searchChatMessages.initiate({ chatId: '4', query: 'trip' }));
    expect(offline.data).toEqual({ ...found, on_device: true });
  });
});
