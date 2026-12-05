import { DeviceId, initAsync, OlmMachine, StoreHandle, UserId } from '@matrix-org/matrix-sdk-crypto-wasm';
import { createRoomCrypto } from '../model/roomCrypto';
import { idbSessionRecords } from '../model/sessionRecordsIdb';
import { cryptoStoreName, unwrapStoreKey } from '../model/storeKey';
import { initVerifiedWasm } from '../model/wasmIntegrity';
import { askPages, decryptPushWith, ownedSession, pushText, type PushSession, type PushToRead } from './pushText';

declare const __CRYPTO_WASM_URL__: string;

interface WorkerScope {
  clients: { matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<readonly { postMessage(message: unknown, transfer: Transferable[]): void }[]> };
  e2eePush?: { text(data: Record<string, unknown>, account: string): Promise<string | null> };
}

const scope = self as unknown as WorkerScope;

const precachedFetch = (async (url: string) => (await caches.match(url)) ?? fetch(url)) as unknown as typeof fetch;

let wasm: Promise<void> | null = null;

const wasmReady = () => {
  wasm ??= initVerifiedWasm(initAsync, __CRYPTO_WASM_URL__, __CRYPTO_WASM_INTEGRITY__, precachedFetch).catch((error: unknown) => {
    wasm = null;
    throw error;
  });
  return wasm;
};

const openMachine = async ({ sessionId, userId }: PushSession) => {
  const record = await idbSessionRecords.get(sessionId);
  if (!record) return null;
  await wasmReady();
  const key = await unwrapStoreKey(record);
  let store: StoreHandle;
  try {
    store = await StoreHandle.openWithKey(cryptoStoreName(sessionId), key);
  } finally {
    key.fill(0);
  }
  try {
    return await OlmMachine.initFromStore(new UserId(userId), new DeviceId(sessionId), store);
  } finally {
    store.free();
  }
};

const decrypt = async (session: PushSession, read: PushToRead) => {
  const machine = await openMachine(session);
  if (!machine) return null;
  try {
    return await decryptPushWith(createRoomCrypto(machine), session, read);
  } finally {
    machine.close();
  }
};

scope.e2eePush = {
  text: (data, account) => pushText(data, account, {
    locks: navigator.locks,
    session: (owner) => ownedSession(idbSessionRecords, owner),
    decrypt,
    askPage: async (read, timeoutMs) => askPages(await scope.clients.matchAll({ type: 'window', includeUncontrolled: true }), read, timeoutMs),
  }),
};
