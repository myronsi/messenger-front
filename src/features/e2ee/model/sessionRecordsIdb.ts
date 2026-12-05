import type { SessionRecord, SessionRecords } from './storeKey';

const DB_NAME = 'messenger-crypto-keys';
const STORE = 'sessions';

const request = <T,>(run: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  run.onsuccess = () => resolve(run.result);
  run.onerror = () => reject(run.error instanceof Error ? run.error : new Error('IndexedDB request failed'));
});

const openDb = () => {
  const opening = indexedDB.open(DB_NAME, 1);
  opening.onupgradeneeded = () => {
    if (!opening.result.objectStoreNames.contains(STORE)) opening.result.createObjectStore(STORE, { keyPath: 'id' });
  };
  return request(opening);
};

const withStore = async <T,>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) => {
  const db = await openDb();
  try {
    return await request(run(db.transaction(STORE, mode).objectStore(STORE)));
  } finally {
    db.close();
  }
};

export const idbSessionRecords: SessionRecords = {
  get: (id) => withStore<SessionRecord | undefined>('readonly', (store) => store.get(id)),
  put: async (record) => { await withStore('readwrite', (store) => store.put(record)); },
  delete: async (id) => { await withStore('readwrite', (store) => store.delete(id)); },
  ids: async () => (await withStore('readonly', (store) => store.getAllKeys())).map(String),
};
