import type { CryptoEngine } from './engine';
import { RuntimeNotReady, type OpenedEngine, type RuntimeDeps, type RuntimeState } from './runtimeTypes';
import { isE2eeUnavailable } from './keyApi';
import { DeviceKeysLost, sendKeyRequests } from './sendKeyRequests';
import { cryptoStoreName } from './storeKey';
import { isWasmIntegrityFailure } from './wasmIntegrity';
import type { E2eeSync } from './syncTypes';

export { RuntimeNotReady } from './runtimeTypes';
export type { EngineStart, OpenedEngine, RuntimeDeps, RuntimeState, RuntimeStatus } from './runtimeTypes';

const RETRY_DELAYS = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000];
const MAX_FLUSH_ROUNDS = 20;
const STABLE_MS = 60_000;

interface Session {
  sessionId: string;
  stopped: boolean;
  opened: OpenedEngine | null;
  userId: string | null;
  since: string | null;
  syncWanted: boolean;
  flushWanted: boolean;
  drainQueued: boolean;
  attempt: number;
  crashes: number;
  openedAt: number;
  opening: Promise<void> | null;
  timer: unknown;
  queue: Promise<unknown>;
  release: () => void;
  done: Promise<void>;
  locked: Promise<void>;
  abort: AbortController;
}

export const createCryptoRuntime = (deps: RuntimeDeps) => {
  const delays = deps.retryDelays ?? RETRY_DELAYS;
  const setTimer = deps.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const now = deps.now ?? Date.now;
  const listeners = new Set<() => void>();
  const keyListeners = new Set<() => void>();
  const keysChanged = () => keyListeners.forEach((listener) => listener());
  let state: RuntimeState = { status: 'idle', userId: null };
  let session: Session | null = null;

  const setState = (current: Session, next: Partial<RuntimeState>) => {
    if (session !== current) return;
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  };

  const exclusive = <T,>(current: Session, task: () => Promise<T>): Promise<T> => {
    const run = current.queue.then(task);
    current.queue = run.catch(() => undefined);
    return run;
  };

  const applySync = async (current: Session, engine: CryptoEngine, sync: E2eeSync) => {
    const processed = await engine.receiveSync(sync);
    if (processed > 0 || sync.device_lists.changed.length > 0) keysChanged();
    current.since = sync.next_batch;
    await deps.storeKeys.saveSince(current.sessionId, sync.next_batch);
    current.syncWanted = current.syncWanted || sync.to_device.more;
    current.flushWanted = true;
  };

  const flush = async (engine: CryptoEngine) => {
    for (let round = 0; round < MAX_FLUSH_ROUNDS; round += 1) {
      const requests = await engine.outgoing();
      if (!requests.length) return;
      await sendKeyRequests(engine, deps.api.send, requests);
    }
  };

  const drain = async (current: Session) => {
    const engine = current.opened?.engine;
    if (!engine) return;
    while (!current.stopped && (current.syncWanted || current.flushWanted)) {
      if (current.syncWanted) {
        current.syncWanted = false;
        await applySync(current, engine, await deps.api.sync(current.since));
      }
      if (current.flushWanted && !current.stopped) {
        current.flushWanted = false;
        await flush(engine);
        if (await engine.replayHeldRequests() > 0) {
          keysChanged();
          current.flushWanted = true;
        }
      }
    }
  };

  const delayAt = (index: number) => delays[Math.min(index, delays.length - 1)];

  const pause = (current: Session, ms: number) => new Promise<void>((resolve) => {
    const { signal } = current.abort;
    if (signal.aborted) return resolve();
    const timer = setTimer(resolve, ms);
    signal.addEventListener('abort', () => { clearTimer(timer); resolve(); }, { once: true });
  });

  const retryLater = (current: Session, run: () => void) => {
    const delay = delayAt(current.attempt);
    current.attempt += 1;
    clearTimer(current.timer);
    current.timer = setTimer(() => {
      current.timer = undefined;
      if (!current.stopped) run();
    }, delay);
  };

  const kick = (current: Session) => {
    if (current.stopped || !current.opened || current.drainQueued) return;
    current.drainQueued = true;
    void exclusive(current, async () => {
      current.drainQueued = false;
      await drain(current);
    }).then(() => {
      current.attempt = 0;
      if (state.status === 'retrying') setState(current, { status: 'ready' });
    }, (error: unknown) => {
      if (current.stopped) return;
      if (error instanceof DeviceKeysLost) {
        setState(current, { status: 'lost' });
        deps.onDeviceLost?.(current.sessionId);
        return;
      }
      current.syncWanted = true;
      current.flushWanted = true;
      if (!current.opened) return;
      if (isE2eeUnavailable(error)) {
        setState(current, { status: 'unavailable' });
        return;
      }
      setState(current, { status: 'retrying' });
      retryLater(current, () => kick(current));
    });
  };

  const open = async (current: Session) => {
    deps.prepareEngine?.();
    const { key, since } = await deps.storeKeys.open(current.sessionId);
    try {
      current.since = since;
      const first = await deps.api.sync(current.since);
      if (first.device_id !== current.sessionId) throw new Error('the server answered for another session');
      if (current.stopped) return;
      const opened = await deps.openEngine({
        userId: first.user_id, deviceId: current.sessionId, storeName: cryptoStoreName(current.sessionId), storeKey: key,
      });
      if (current.stopped) {
        await opened.stop();
        return;
      }
      current.opened = opened;
      current.openedAt = now();
      current.userId = first.user_id;
      await deps.storeKeys.saveUser(current.sessionId, first.user_id);
      void opened.crashed?.then(() => restartAfterCrash(current, opened));
      await exclusive(current, async () => {
        await applySync(current, opened.engine, first);
        await opened.engine.trackUsers([first.user_id]);
      });
    } finally {
      key.fill(0);
    }
    if (current.stopped) return;
    void deps.storeKeys.forgetOthers(current.sessionId).catch(() => undefined);
    current.attempt = 0;
    setState(current, { status: 'ready', userId: current.userId });
    kick(current);
  };

  const openLoop = async (current: Session) => {
    setState(current, { status: 'starting' });
    for (;;) {
      try {
        await open(current);
        return;
      } catch (error) {
        if (current.stopped) return;
        await current.opened?.stop().catch(() => undefined);
        current.opened = null;
        if (isWasmIntegrityFailure(error)) {
          setState(current, { status: 'integrity-failed' });
          return;
        }
        if (isE2eeUnavailable(error)) {
          setState(current, { status: 'unavailable' });
          return;
        }
        setState(current, { status: 'retrying' });
        await pause(current, delayAt(current.attempt++));
        if (current.stopped) return;
      }
    }
  };

  const openUntilReady = (current: Session) => {
    current.opening ??= openLoop(current).finally(() => { current.opening = null; });
    return current.opening;
  };

  const restartAfterCrash = async (current: Session, crashed: OpenedEngine) => {
    if (current.stopped || current.opened !== crashed) return;
    current.opened = null;
    await crashed.stop().catch(() => undefined);
    if (now() - current.openedAt >= STABLE_MS) current.crashes = 0;
    setState(current, { status: 'retrying' });
    await pause(current, delayAt(current.crashes++));
    if (!current.stopped) await openUntilReady(current);
  };

  const holdLock = async (current: Session) => {
    if (current.stopped) return;
    await openUntilReady(current);
    await current.done;
  };

  return {
    getState: () => state,
    sessionKey: (): object | null => session,
    subscribeKeys(listener: () => void) {
      keyListeners.add(listener);
      return () => { keyListeners.delete(listener); };
    },
    keysChanged,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    start(sessionId: string) {
      if (session && !session.stopped && session.sessionId === sessionId) return;
      if (session) void this.stop();
      let release = () => undefined as void;
      const done = new Promise<void>((resolve) => { release = resolve; });
      const current: Session = {
        sessionId, stopped: false, opened: null, userId: null, since: null, syncWanted: true, flushWanted: true,
        drainQueued: false, attempt: 0, crashes: 0, openedAt: 0, opening: null, timer: undefined, queue: Promise.resolve(), release, done,
        locked: Promise.resolve(), abort: new AbortController(),
      };
      session = current;
      setState(current, { status: 'waiting', userId: null });
      current.locked = deps.lock(`e2ee-crypto:${sessionId}`, () => holdLock(current), current.abort.signal).catch(() => {
        setState(current, { status: 'unavailable' });
      });
    },
    requestSync() {
      const current = session;
      if (!current || current.stopped) return;
      current.syncWanted = true;
      if (!current.opened) return;
      current.attempt = 0;
      clearTimer(current.timer);
      kick(current);
    },
    flushSoon() {
      const current = session;
      if (!current || current.stopped) return;
      current.flushWanted = true;
      kick(current);
    },
    async use<T>(task: (engine: CryptoEngine, userId: string) => Promise<T>): Promise<T> {
      const current = session;
      const engine = current?.opened?.engine;
      if (!current || current.stopped || !engine || !current.userId) throw new RuntimeNotReady();
      const userId = current.userId;
      try {
        return await exclusive(current, () => task(engine, userId));
      } finally {
        current.flushWanted = true;
        kick(current);
      }
    },
    async stop() {
      const current = session;
      if (!current) return;
      current.stopped = true;
      current.abort.abort();
      clearTimer(current.timer);
      state = { status: 'stopped', userId: null };
      listeners.forEach((listener) => listener());
      session = null;
      const opened = current.opened;
      current.opened = null;
      await current.queue;
      await opened?.stop().catch(() => undefined);
      current.release();
      await current.locked;
    },
  };
};

export type CryptoRuntime = ReturnType<typeof createCryptoRuntime>;
