import type { CryptoEngine } from './engine';
import type { KeyApi } from './keyApi';
import type { StoreKeys } from './storeKey';

export type RuntimeStatus = 'idle' | 'waiting' | 'starting' | 'ready' | 'retrying' | 'unavailable' | 'integrity-failed' | 'lost' | 'stopped';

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
  storeKeys: Pick<StoreKeys, 'open' | 'saveSince' | 'saveUser' | 'forgetOthers'>;
  lock: (name: string, task: () => Promise<void>, signal: AbortSignal) => Promise<void>;
  openEngine: (start: EngineStart) => Promise<OpenedEngine>;
  prepareEngine?: () => void;
  onDeviceLost?: (sessionId: string) => void;
  retryDelays?: readonly number[];
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
  now?: () => number;
}

export class RuntimeNotReady extends Error {
  constructor() { super('End-to-end encryption is not ready on this device yet.'); }
}
