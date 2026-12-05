import { DeviceId, initAsync, OlmMachine, StoreHandle, UserId } from '@matrix-org/matrix-sdk-crypto-wasm';
import { createCryptoEngine, type CryptoEngine } from '../model/engine';
import { serveRpc, type RpcPort } from './rpc';

export interface WorkerStart {
  userId: string;
  deviceId: string;
  storeName: string;
  storeKey: Uint8Array;
}

export type WorkerApi = CryptoEngine & { start(params: WorkerStart): Promise<void> };

let engine: CryptoEngine | null = null;

const start = async ({ userId, deviceId, storeName, storeKey }: WorkerStart) => {
  if (engine) throw new Error('the crypto engine is already running');
  await initAsync();
  const store = await StoreHandle.openWithKey(storeName, storeKey);
  storeKey.fill(0);
  try {
    engine = createCryptoEngine(await OlmMachine.initFromStore(new UserId(userId), new DeviceId(deviceId), store));
  } finally {
    store.free();
  }
};

const close = async () => {
  const running = engine;
  engine = null;
  await running?.close();
};

serveRpc(self as unknown as RpcPort, () => (engine ? { ...engine, start, close } : { start, close }));
