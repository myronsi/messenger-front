import type { CryptoEngine } from './engine';
import { problemCode, problemStatus } from '@/shared/api/problem';
import { isE2eeUnavailable, type KeyApi } from './keyApi';
import type { KeyRequest } from './keyRequests';
import { cryptoStoreName, type StoreKeys } from './storeKey';
import type { E2eeSync } from './syncTypes';

export type RuntimeStatus = 'idle' | 'waiting' | 'starting' | 'ready' | 'retrying' | 'unavailable' | 'lost' | 'stopped';

export interface RuntimeState {
  status: RuntimeStatus;
  userId: string | null;
}

export interface EngineStart {
  userId: string;
  deviceId: string;
  storeName: string;
  storeKey: Uint8Array;
}

export interface OpenedEngine {
  engine: CryptoEngine;
  stop: () => Promise<void>;
  crashed?: Promise<void>;
}

export interface RuntimeDeps {
  api: Pick<KeyApi, 'send' | 'sync'>;
  storeKeys: Pick<StoreKeys, 'open' | 'saveSince' | 'forgetOthers'>;
  lock: (name: string, task: () => Promise<void>, signal: AbortSignal) => Promise<void>;
  openEngine: (start: EngineStart) => Promise<OpenedEngine>;
  onDeviceLost?: (sessionId: string) => void;
  retryDelays?: readonly number[];
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

export class RuntimeNotReady extends Error {
  constructor() { super('End-to-end encryption is not ready on this device yet.'); }
}

export class DeviceKeysLost extends Error {
  constructor() { super('The server holds other keys for this session; the local crypto store was lost.'); }
}

const RETRY_DELAYS = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000];
const MAX_FLUSH_ROUNDS = 20;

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
  timer: unknown;
  queue: Promise<unknown>;
  release: () => void;
  done: Promise<void>;
  locked: Promise<void>;
  abort: AbortController;
}

export const sendKeyRequests = async (engine: CryptoEngine, send: KeyApi['send'], requests: KeyRequest[]) => {
  for (const request of requests) {
    const response = await send(request.call).catch((error: unknown) => {
      throw request.call.kind === 'keys-upload' && problemStatus(error) === 409 && problemCode(error) === 'conflict' ? new DeviceKeysLost() : error;
    });
    if (request.id && request.type !== undefined) await engine.markSent(request.id, request.type, response);
  }
};

export const createCryptoRuntime = (deps: RuntimeDeps) => {
  const delays = deps.retryDelays ?? RETRY_DELAYS;
  const setTimer = deps.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const listeners = new Set<() => void>();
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
    await engine.receiveSync(sync);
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
      }
    }
  };

  const retryLater = (current: Session, run: () => void) => {
    const delay = delays[Math.min(current.attempt, delays.length - 1)];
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
      current.userId = first.user_id;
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

  const openUntilReady = async (current: Session) => {
    setState(current, { status: 'starting' });
    for (;;) {
      try {
        await open(current);
        return;
      } catch (error) {
        if (current.stopped) return;
        await current.opened?.stop().catch(() => undefined);
        current.opened = null;
        if (isE2eeUnavailable(error)) {
          setState(current, { status: 'unavailable' });
          return;
        }
        setState(current, { status: 'retrying' });
        await new Promise<void>((resolve) => retryLater(current, resolve));
        if (current.stopped) return;
      }
    }
  };

  const restartAfterCrash = async (current: Session, crashed: OpenedEngine) => {
    if (current.stopped || current.opened !== crashed) return;
    current.opened = null;
    await crashed.stop().catch(() => undefined);
    if (!current.stopped) await openUntilReady(current);
  };

  const holdLock = async (current: Session) => {
    if (current.stopped) return;
    await openUntilReady(current);
    await current.done;
  };

  return {
    getState: () => state,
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
        drainQueued: false, attempt: 0, timer: undefined, queue: Promise.resolve(), release, done, locked: Promise.resolve(),
        abort: new AbortController(),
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
