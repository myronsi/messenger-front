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
  runtime: { start: vi.fn(), stop: vi.fn(), requestSync: vi.fn() },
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
