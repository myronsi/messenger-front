import { DeviceId, initAsync, OlmMachine, StoreHandle, UserId } from '@matrix-org/matrix-sdk-crypto-wasm';
import cryptoWasmUrl from '@matrix-crypto-wasm/matrix_sdk_crypto_wasm_bg.wasm?url';
import { createCryptoEngine, type CryptoEngine } from '../model/engine';
import { initVerifiedWasm } from '../model/wasmIntegrity';
import { serveRpc, type RpcPort } from './rpc';

export interface WorkerStart {
  userId: string;
  deviceId: string;
  storeName: string;
  storeKey: Uint8Array;
}

export type WorkerApi = CryptoEngine & { start(params: WorkerStart): Promise<void>; prepare(): Promise<void> };

let engine: CryptoEngine | null = null;
let wasm: Promise<void> | null = null;

const prepare = () => {
  wasm ??= initVerifiedWasm(initAsync, cryptoWasmUrl, __CRYPTO_WASM_INTEGRITY__).catch((error: unknown) => {
    wasm = null;
    throw error;
  });
  return wasm;
};

const start = async ({ userId, deviceId, storeName, storeKey }: WorkerStart) => {
  if (engine) throw new Error('the crypto engine is already running');
  await prepare();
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

serveRpc(self as unknown as RpcPort, () => (engine ? { ...engine, start, close, prepare } : { start, close, prepare }));
