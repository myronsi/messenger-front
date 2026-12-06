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

export const memoryEngines = (disk = new Map<string, OlmMachine>()) => {
  const started: EngineStart[] = [];
  const machines: OlmMachine[] = [];
  const crashes: (() => void)[] = [];
  const open = async (start: EngineStart): Promise<OpenedEngine> => {
    started.push({ ...start, storeKey: new Uint8Array(start.storeKey) });
    const machine = disk.get(start.storeName) ?? await OlmMachine.initialize(new UserId(start.userId), new DeviceId(start.deviceId));
    disk.set(start.storeName, machine);
    machines.push(machine);
    const crashed = new Promise<void>((resolve) => { crashes.push(resolve); });
    return { engine: createCryptoEngine(machine), stop: async () => undefined, crashed };
  };
  return { open, started, machines, disk, crash: (index: number) => crashes[index]() };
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
    saveUser: async () => undefined,
    forgetOthers: async (sessionId: string) => { forgotten.push(`others-than:${sessionId}`); },
  };
};
