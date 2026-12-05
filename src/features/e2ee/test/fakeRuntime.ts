import { DeviceId, OlmMachine, UserId } from '@matrix-org/matrix-sdk-crypto-wasm';
import { createCryptoEngine } from '../model/engine';
import type { EngineStart, OpenedEngine, RuntimeDeps } from '../model/cryptoRuntime';
import type { FakeKeyServer } from './fakeKeyServer';

export const fakeLocks = () => {
  const held = new Map<string, Promise<void>>();
  const lock = async (name: string, task: () => Promise<void>, signal?: AbortSignal) => {
    while (held.has(name)) {
      const aborted = new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve()));
      await Promise.race([held.get(name), aborted]);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    }
    const run = task();
    held.set(name, run.then(() => undefined, () => undefined));
    try {
      await run;
    } finally {
      held.delete(name);
    }
  };
  return { lock, isHeld: (name: string) => held.has(name) };
};

export const memoryEngines = () => {
  const started: EngineStart[] = [];
  const machines: OlmMachine[] = [];
  const open = async (start: EngineStart): Promise<OpenedEngine> => {
    started.push({ ...start, storeKey: new Uint8Array(start.storeKey) });
    const machine = await OlmMachine.initialize(new UserId(start.userId), new DeviceId(start.deviceId));
    machines.push(machine);
    const engine = createCryptoEngine(machine);
    return { engine, stop: () => engine.close() };
  };
  return { open, started, machines };
};

export const timers = () => {
  const pending: (() => void)[] = [];
  return {
    setTimer: (run: () => void) => { pending.push(run); return run; },
    clearTimer: (timer: unknown) => {
      const index = pending.indexOf(timer as () => void);
      if (index >= 0) pending.splice(index, 1);
    },
    runAll: () => pending.splice(0).forEach((run) => run()),
    count: () => pending.length,
  };
};

export const serverApi = (server: FakeKeyServer, userId: string, deviceId: string): RuntimeDeps['api'] => ({
  send: server.senderFor(userId, deviceId),
  sync: async (since) => server.sync(userId, deviceId, since),
});

export const memoryStoreKeys = () => {
  const since = new Map<string, string>();
  const forgotten: string[] = [];
  return {
    since,
    forgotten,
    open: async (sessionId: string) => ({ key: new Uint8Array(32).fill(7), since: since.get(sessionId) ?? null, fresh: !since.has(sessionId) }),
    saveSince: async (sessionId: string, value: string) => { since.set(sessionId, value); },
    forgetOthers: async (sessionId: string) => { forgotten.push(`others-than:${sessionId}`); },
  };
};
