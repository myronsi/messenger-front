import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FakeKeyServer, problem } from '../test/fakeKeyServer';
import { fakeLocks, memoryEngines, memoryStoreKeys, serverApi, timers } from '../test/fakeRuntime';
import { createCryptoRuntime, RuntimeNotReady, type CryptoRuntime, type RuntimeDeps, type RuntimeStatus } from './cryptoRuntime';

const userId = '@0b6a2a9e-3f7e-4c41-9d0b-5d7f3f1e2a10:messenger';
const sessionId = 'a1f4c2d6-0e7b-4b8a-9c3d-6e5f4a3b2c10';
const otherUser = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const lockName = `e2ee-crypto:${sessionId}`;

const until = async (runtime: CryptoRuntime, status: RuntimeStatus) => {
  await vi.waitFor(() => expect(runtime.getState().status).toBe(status), { timeout: 3000 });
};

const setup = (server = new FakeKeyServer(), locks = fakeLocks(), extra: Partial<RuntimeDeps> = {}, engines = memoryEngines()) => {
  const storeKeys = memoryStoreKeys();
  const clock = timers();
  const api = serverApi(server, userId, sessionId);
  const runtime = createCryptoRuntime({ api, storeKeys, lock: locks.lock, openEngine: engines.open, ...clock, ...extra });
  return { server, locks, engines, storeKeys, clock, api, runtime };
};

describe('crypto runtime', () => {
  beforeAll(async () => {
    await initAsync();
  });

  it('opens the session store under the lock, uploads keys and remembers the sync position', async () => {
    const { runtime, server, engines, storeKeys, locks } = setup();
    runtime.start(sessionId);
    await until(runtime, 'ready');

    expect(locks.isHeld(lockName)).toBe(true);
    expect(engines.started[0]).toMatchObject({ userId, deviceId: sessionId, storeName: `messenger-crypto-${sessionId}` });
    await vi.waitFor(() => expect(server.oneTimeKeyCount(userId, sessionId)).toBeGreaterThan(0));
    expect(server.calls.some((call) => call.kind === 'keys-query')).toBe(true);
    expect(storeKeys.since.get(sessionId)).toBeTruthy();
    expect(storeKeys.forgotten).toEqual([`others-than:${sessionId}`]);
    expect(runtime.getState().userId).toBe(userId);
    await runtime.stop();
    expect(locks.isHeld(lockName)).toBe(false);
  });

  it('starts preparing the engine before the first sync, and names the user of the session', async () => {
    const order: string[] = [];
    const prepareEngine = vi.fn(() => { order.push('prepare'); });
    const { runtime, api, storeKeys } = setup(new FakeKeyServer(), fakeLocks(), { prepareEngine });
    const sync = api.sync;
    vi.spyOn(api, 'sync').mockImplementation(async (since) => { order.push('sync'); return sync(since); });
    const saveUser = vi.spyOn(storeKeys, 'saveUser');
    runtime.start(sessionId);
    await until(runtime, 'ready');

    expect(order.slice(0, 2)).toEqual(['prepare', 'sync']);
    expect(saveUser).toHaveBeenCalledWith(sessionId, userId);
    await runtime.stop();
  });

  it('syncs again on request and keeps syncing while the server says more messages wait', async () => {
    const { runtime, server, api } = setup();
    const sync = vi.spyOn(api, 'sync');
    runtime.start(sessionId);
    await until(runtime, 'ready');
    await vi.waitFor(() => expect(server.oneTimeKeyCount(userId, sessionId)).toBeGreaterThan(0));
    sync.mockClear();
    server.syncPageSize = 2;
    for (let index = 0; index < 5; index += 1) server.queueToDevice(otherUser, userId, sessionId, 'io.messenger.e2ee.ping', { index });

    runtime.requestSync();

    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(3));
    expect(sync.mock.calls.map(([since]) => since?.split('.')[1])).toEqual(['0', '2', '4']);
    await vi.waitFor(() => expect(server.pending(userId, sessionId)).toBe(1));
    runtime.requestSync();
    await vi.waitFor(() => expect(server.pending(userId, sessionId)).toBe(0));
    await runtime.stop();
  });

  it('lets a second tab of the same session wait until the first one stops', async () => {
    const shared = fakeLocks();
    const first = setup(new FakeKeyServer(), shared);
    const second = setup(first.server, shared, {}, memoryEngines(first.engines.disk));
    first.runtime.start(sessionId);
    await until(first.runtime, 'ready');
    second.runtime.start(sessionId);
    await Promise.resolve();

    expect(second.runtime.getState().status).toBe('waiting');
    expect(second.engines.started).toHaveLength(0);

    await first.runtime.stop();
    await until(second.runtime, 'ready');
    expect(second.engines.started).toHaveLength(1);
    await second.runtime.stop();
  });

  it('stops a tab that still waits for the lock without waiting for the other tab', async () => {
    const shared = fakeLocks();
    const first = setup(new FakeKeyServer(), shared);
    const second = setup(first.server, shared, {}, memoryEngines(first.engines.disk));
    first.runtime.start(sessionId);
    await until(first.runtime, 'ready');
    second.runtime.start(sessionId);

    await second.runtime.stop();

    expect(second.engines.started).toHaveLength(0);
    expect(shared.isHeld(lockName)).toBe(true);
    await first.runtime.stop();
  });

  it('stays off and lets go of the lock when the server has end-to-end encryption turned off', async () => {
    const { runtime, api, locks, engines } = setup();
    vi.spyOn(api, 'sync').mockRejectedValue(problem(501, 'not_implemented'));
    runtime.start(sessionId);
    await until(runtime, 'unavailable');
    await runtime.stop();
    expect(locks.isHeld(lockName)).toBe(false);
    expect(engines.started).toHaveLength(0);
    await expect(runtime.use(async () => 1)).rejects.toBeInstanceOf(RuntimeNotReady);
  });

  it('ends in the integrity state without a retry when the crypto module fails its integrity check', async () => {
    const open = vi.fn().mockRejectedValue(new Error('e2ee_wasm_integrity_failed'));
    const { runtime, clock, locks } = setup(new FakeKeyServer(), fakeLocks(), { openEngine: open });
    runtime.start(sessionId);
    await until(runtime, 'integrity-failed');
    expect(clock.count()).toBe(0);
    clock.runAll();
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(1);
    expect(runtime.getState().status).toBe('integrity-failed');
    await expect(runtime.use(async () => 1)).rejects.toBeInstanceOf(RuntimeNotReady);
    await runtime.stop();
    expect(locks.isHeld(lockName)).toBe(false);
  });

  it('retries a failed request later and goes back to ready', async () => {
    const { runtime, api, clock, server } = setup();
    const send = vi.spyOn(api, 'send').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    runtime.start(sessionId);
    await until(runtime, 'retrying');
    expect(clock.count()).toBe(1);

    clock.runAll();

    await until(runtime, 'ready');
    await vi.waitFor(() => expect(server.oneTimeKeyCount(userId, sessionId)).toBeGreaterThan(0));
    expect(send.mock.calls.length).toBeGreaterThan(1);
    await runtime.stop();
  });

  it('retries the start when the first sync fails for a reason other than a turned-off server', async () => {
    const { runtime, api, clock } = setup();
    vi.spyOn(api, 'sync').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    runtime.start(sessionId);
    await until(runtime, 'retrying');
    clock.runAll();
    await until(runtime, 'ready');
    await runtime.stop();
  });

  it('reports a lost device when the server already holds other keys for this session', async () => {
    const server = new FakeKeyServer();
    const first = setup(server);
    first.runtime.start(sessionId);
    await until(first.runtime, 'ready');
    await vi.waitFor(() => expect(server.oneTimeKeyCount(userId, sessionId)).toBeGreaterThan(0));
    await first.runtime.stop();

    const onDeviceLost = vi.fn();
    const { runtime, clock } = setup(server, fakeLocks(), { onDeviceLost });
    runtime.start(sessionId);
    await until(runtime, 'lost');
    expect(onDeviceLost).toHaveBeenCalledWith(sessionId);
    expect(clock.count()).toBe(0);
    await runtime.stop();
  });

  it('keeps the session when the one-time key quota is full', async () => {
    const onDeviceLost = vi.fn();
    const { runtime, api } = setup(new FakeKeyServer(), fakeLocks(), { onDeviceLost });
    const send = api.send;
    vi.spyOn(api, 'send').mockImplementation(async (call) => {
      if (call.kind === 'keys-upload') throw problem(409, 'limit_reached');
      return send(call);
    });
    runtime.start(sessionId);
    await until(runtime, 'retrying');
    expect(onDeviceLost).not.toHaveBeenCalled();
    await runtime.stop();
  });

  it('starts a new engine after a worker crash, waiting longer each time it crashes again soon', async () => {
    const clock = timers();
    const setTimer = vi.fn(clock.setTimer);
    const { runtime, engines } = setup(new FakeKeyServer(), fakeLocks(), { retryDelays: [10, 20, 30], setTimer, clearTimer: clock.clearTimer, now: () => 0 });
    runtime.start(sessionId);
    await until(runtime, 'ready');

    engines.crash(0);
    await until(runtime, 'retrying');
    expect(engines.started).toHaveLength(1);
    expect(setTimer).toHaveBeenLastCalledWith(expect.any(Function), 10);
    clock.runAll();
    await until(runtime, 'ready');
    expect(engines.started).toHaveLength(2);

    engines.crash(1);
    await until(runtime, 'retrying');
    expect(setTimer).toHaveBeenLastCalledWith(expect.any(Function), 20);
    clock.runAll();
    await until(runtime, 'ready');
    await expect(runtime.use(async () => 'works')).resolves.toBe('works');
    await runtime.stop();
  });

  it('stops at once while the start waits to retry and lets go of the lock', async () => {
    const { runtime, api, locks } = setup();
    vi.spyOn(api, 'sync').mockRejectedValue(new TypeError('Failed to fetch'));
    runtime.start(sessionId);
    await until(runtime, 'retrying');

    await runtime.stop();

    expect(locks.isHeld(lockName)).toBe(false);
    expect(runtime.getState().status).toBe('stopped');
  });

  it('runs setup work one task at a time with the engine and the Matrix user id', async () => {
    const { runtime } = setup();
    runtime.start(sessionId);
    await until(runtime, 'ready');
    const order: string[] = [];
    await Promise.all([
      runtime.use(async (_, id) => { order.push(`a:${id}`); await Promise.resolve(); order.push('a-done'); }),
      runtime.use(async () => { order.push('b'); }),
    ]);
    expect(order).toEqual([`a:${userId}`, 'a-done', 'b']);
    await runtime.stop();
    expect(runtime.getState().status).toBe('stopped');
  });

  it('lets waiting engine work run between sync pages, so a verification update is not held behind a long transfer', async () => {
    const { runtime, server, api } = setup();
    runtime.start(sessionId);
    await until(runtime, 'ready');
    await vi.waitFor(() => expect(server.oneTimeKeyCount(userId, sessionId)).toBeGreaterThan(0));
    server.syncPageSize = 1;
    for (let index = 0; index < 4; index += 1) server.queueToDevice(otherUser, userId, sessionId, 'io.messenger.e2ee.ping', { index });
    const order: string[] = [];
    const sync = api.sync;
    let queued = false;
    vi.spyOn(api, 'sync').mockImplementation(async (since) => {
      order.push('sync');
      if (!queued) {
        queued = true;
        void runtime.use(async () => { order.push('task'); });
      }
      return sync(since);
    });

    runtime.requestSync();

    await vi.waitFor(() => expect(order.filter((step) => step === 'sync').length).toBeGreaterThanOrEqual(4));
    expect(order.indexOf('task')).toBe(1);
    await runtime.stop();
  });
});
