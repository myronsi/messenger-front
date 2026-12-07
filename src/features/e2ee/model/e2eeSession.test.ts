import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerEvent } from '@myronsi/messenger-api';
import type { RuntimeDeps } from './cryptoRuntime';

const h = vi.hoisted(() => ({
  token: 'token-a' as string | null,
  order: [] as string[],
  listener: (_token: string | null) => undefined as void,
  handlers: {} as { onOpen?: () => void; onEvent?: (event: ServerEvent) => void },
  deps: null as RuntimeDeps | null,
  post: vi.fn(),
  endSession: vi.fn(),
  runtime: {
    start: vi.fn(), stop: vi.fn(), requestSync: vi.fn(), keysChanged: vi.fn(),
    state: { status: 'idle', userId: null as string | null },
    stateListeners: new Set<() => void>(),
    keyListeners: new Set<() => void>(),
    getState() { return this.state; },
    subscribe(listener: () => void) { h.runtime.stateListeners.add(listener); return () => { h.runtime.stateListeners.delete(listener); }; },
    subscribeKeys(listener: () => void) { h.runtime.keyListeners.add(listener); return () => { h.runtime.keyListeners.delete(listener); }; },
  },
  sharing: {
    handleLine: vi.fn(async () => undefined), answerRequests: vi.fn(async () => undefined), catchUp: vi.fn(async () => undefined),
    receive: vi.fn(async () => 0), reset: vi.fn(),
  },
  forget: vi.fn(),
}));

vi.mock('@/shared/api/client', () => ({ apiClient: { POST: h.post } }));
vi.mock('@/shared/api/realtime', () => ({
  realtime: { subscribe: (handlers: typeof h.handlers) => { h.handlers = handlers; return () => { h.order.push('realtime-off'); }; } },
}));
vi.mock('@/shared/auth/session', () => ({
  getAccessToken: () => h.token,
  subscribeToAccessToken: (listener: (token: string | null) => void) => { h.listener = listener; return () => undefined; },
  endSession: h.endSession,
}));
vi.mock('@/shared/auth/tokenClaims', () => ({ getTokenSession: (token: string | null) => (token ? `session-${token.slice(-1)}` : null) }));
vi.mock('@/shared/offline/idbBackend', () => ({ deleteIdbDatabase: vi.fn() }));
vi.mock('./sessionRecordsIdb', () => ({ idbSessionRecords: {} }));
vi.mock('./storeKey', () => ({ createStoreKeys: () => ({ forget: h.forget }) }));
vi.mock('./workerEngine', () => ({ openWorkerEngine: vi.fn(), prepareWorkerEngine: vi.fn(), webLock: vi.fn() }));
vi.mock('./keyApi', () => ({ keyApi: {} }));
vi.mock('./verificationFlow', () => ({ createVerificationFlow: () => ({ start: () => () => undefined }) }));
vi.mock('./historySharingApi', async (original) => ({ ...await original<typeof import('./historySharingApi')>(), historySharingApi: {} }));
vi.mock('./historySharing', () => ({ createHistorySharing: () => h.sharing }));
vi.mock('./cryptoRuntime', () => ({
  createCryptoRuntime: (deps: RuntimeDeps) => { h.deps = deps; return h.runtime; },
}));

const load = async () => import('./e2eeSession');

describe('e2ee session', () => {
  beforeEach(() => {
    vi.resetModules();
    h.token = 'token-a';
    h.order = [];
    h.post.mockReset().mockImplementation(async (path: string) => { h.order.push(`post ${path}`); return {}; });
    h.endSession.mockReset().mockImplementation(() => { h.order.push('end-session'); });
    h.runtime.start.mockReset();
    h.runtime.requestSync.mockReset();
    h.runtime.stop.mockReset().mockImplementation(async () => { h.order.push('stop'); });
    h.forget.mockReset().mockImplementation(async (sessionId: string) => { h.order.push(`forget ${sessionId}`); });
    h.runtime.state = { status: 'idle', userId: null };
    h.runtime.keysChanged.mockReset();
    Object.values(h.sharing).forEach((spy) => spy.mockClear());
  });

  const becomeReady = (userId: string | null) => {
    h.runtime.state = { status: userId ? 'ready' : 'stopped', userId };
    h.runtime.stateListeners.forEach((listener) => listener());
  };

  it('catches up on history bundles once per signed-in user, receives on new keys and forgets the waiting state at sign-out', async () => {
    h.sharing.receive.mockResolvedValue(1);
    const { startE2eeSession } = await load();
    const end = startE2eeSession();

    becomeReady('@1001:messenger');
    becomeReady('@1001:messenger');
    await vi.waitFor(() => expect(h.sharing.receive).toHaveBeenCalledTimes(1));
    expect(h.sharing.catchUp).toHaveBeenCalledTimes(1);
    expect(h.runtime.keysChanged).toHaveBeenCalledTimes(1);

    h.runtime.keyListeners.forEach((listener) => listener());
    expect(h.sharing.receive).toHaveBeenCalledTimes(2);

    becomeReady(null);
    expect(h.sharing.reset).toHaveBeenCalledTimes(1);
    end();
    expect(h.runtime.stateListeners.size).toBe(0);
    expect(h.runtime.keyListeners.size).toBe(0);
  });

  it('hands join lines and history requests from the socket to history sharing', async () => {
    const { startE2eeSession } = await load();
    startE2eeSession();
    const message = (systemEvent: object) => ({
      type: 'message', chat_id: '77',
      data: { message: { id: '9', chat_id: '77', created_at: '2026-12-06T10:00:00Z', reactions: [], system_event: systemEvent } },
    }) as unknown as ServerEvent;

    h.handlers.onEvent?.(message({ kind: 'member_added', actor_id: '1001', target_id: '1003', invited_by: '1001' }));
    h.handlers.onEvent?.(message({ kind: 'member_added', actor_id: '1001', target_id: '1003' }));
    h.handlers.onEvent?.(message({ kind: 'group_renamed', actor_id: '1001' }));
    h.handlers.onEvent?.({ type: 'group_history_requested', chat_id: '77', data: { user_id: '1003' } } as unknown as ServerEvent);

    expect(h.sharing.handleLine).toHaveBeenCalledTimes(1);
    expect(h.sharing.handleLine).toHaveBeenCalledWith({
      chatId: '77', messageId: '9', kind: 'member_added', byLink: false, memberId: '1003', invitedBy: '1001', at: Date.parse('2026-12-06T10:00:00Z'),
    });
    expect(h.sharing.answerRequests).toHaveBeenCalledWith('77', ['1003']);
  });

  it('starts the runtime for the signed-in session and syncs on reconnect and on e2ee_sync', async () => {
    const { startE2eeSession } = await load();
    const end = startE2eeSession();
    expect(h.runtime.start).toHaveBeenCalledWith('session-a');

    h.handlers.onOpen?.();
    h.handlers.onEvent?.({ type: 'e2ee_sync' } as ServerEvent);
    h.handlers.onEvent?.({ type: 'typing' } as ServerEvent);
    expect(h.runtime.requestSync).toHaveBeenCalledTimes(2);

    end();
    expect(h.order).toContain('realtime-off');
    expect(h.runtime.stop).toHaveBeenCalled();
  });

  it.each([
    ['signs out', null],
    ['switches to another session', 'token-b'],
  ])('stops the runtime first and then deletes the old store when the user %s', async (_, next) => {
    const { startE2eeSession } = await load();
    startE2eeSession();

    h.listener(next);

    await vi.waitFor(() => expect(h.order).toEqual(['stop', 'forget session-a']));
  });

  it('starts the runtime when the session token arrives after the start, as after a page reload', async () => {
    h.token = null;
    const { startE2eeSession } = await load();
    startE2eeSession();
    expect(h.runtime.start).not.toHaveBeenCalled();

    h.token = 'token-a';
    h.listener('token-a');

    expect(h.runtime.start).toHaveBeenCalledWith('session-a');
  });

  it('starts the runtime again for the new session after the old store is gone', async () => {
    h.runtime.start.mockImplementation((sessionId: string) => { h.order.push(`start ${sessionId}`); });
    const { startE2eeSession } = await load();
    startE2eeSession();

    h.listener('token-b');

    await vi.waitFor(() => expect(h.order).toEqual(['start session-a', 'stop', 'forget session-a', 'start session-b']));
  });

  it('starts the new session after the old one is stopped when the token goes to nobody and to another session in one tick', async () => {
    h.runtime.start.mockImplementation((sessionId: string) => { h.order.push(`start ${sessionId}`); });
    const { startE2eeSession } = await load();
    startE2eeSession();

    h.listener(null);
    h.listener('token-b');

    await vi.waitFor(() => expect(h.order).toEqual(['start session-a', 'stop', 'forget session-a', 'start session-b']));
  });

  it('starts nothing for a token while no runtime is wanted', async () => {
    h.token = null;
    const { startE2eeSession } = await load();
    h.token = 'token-a';
    h.listener('token-a');
    expect(h.runtime.start).not.toHaveBeenCalled();
    const end = startE2eeSession();
    end();
    h.listener(null);
    h.listener('token-b');
    await vi.waitFor(() => expect(h.forget).toHaveBeenCalledWith('session-a'));
    await Promise.resolve();

    expect(h.runtime.start).toHaveBeenCalledTimes(1);
  });

  it('keeps the store when the token is only refreshed for the same session', async () => {
    const { startE2eeSession } = await load();
    startE2eeSession();

    h.listener('token-2a');
    h.listener('token-3a');
    await Promise.resolve();

    expect(h.runtime.stop).not.toHaveBeenCalled();
    expect(h.forget).not.toHaveBeenCalled();
  });

  it('signs out through the server when the device keys of the current session are lost', async () => {
    await load();

    h.deps?.onDeviceLost?.('session-b');
    h.deps?.onDeviceLost?.('session-a');

    await vi.waitFor(() => expect(h.order).toEqual(['post /auth/logout', 'end-session']));
  });
});
