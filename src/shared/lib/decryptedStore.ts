export interface SealedRecord {
  place: string;
  savedAt: number;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

export interface DecryptedOwner {
  scope: string;
  key: CryptoKey;
}

export interface DecryptedBackend {
  owner(): Promise<DecryptedOwner | undefined>;
  reset(owner: DecryptedOwner): Promise<void>;
  records(): Promise<SealedRecord[]>;
  put(records: SealedRecord[]): Promise<void>;
  delete(places: string[]): Promise<void>;
  placesOf(chatId?: string): Promise<string[]>;
  destroy(): Promise<void>;
}

export const DECRYPTED_DB_NAME = 'messenger-decrypted-texts';

const request = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
});

const committed = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
});

export const idbDecryptedBackend = (): DecryptedBackend => {
  let database: Promise<IDBDatabase> | null = null;
  const open = () => database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DECRYPTED_DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('texts', { keyPath: 'place' });
      req.result.createObjectStore('meta');
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        database = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  }).catch((error: unknown) => {
    database = null;
    throw error;
  });
  const write = async (stores: string[], fn: (tx: IDBTransaction) => void) => {
    const tx = (await open()).transaction(stores, 'readwrite');
    fn(tx);
    await committed(tx);
  };
  const store = async (name: string) => (await open()).transaction(name).objectStore(name);
  return {
    owner: async () => request((await store('meta')).get('owner')) as Promise<DecryptedOwner | undefined>,
    reset: (owner) => write(['texts', 'meta'], (tx) => {
      tx.objectStore('texts').clear();
      tx.objectStore('meta').put(owner, 'owner');
    }),
    records: async () => request((await store('texts')).getAll()) as Promise<SealedRecord[]>,
    put: (records) => write(['texts'], (tx) => records.forEach((record) => tx.objectStore('texts').put(record))),
    delete: (places) => write(['texts'], (tx) => places.forEach((place) => tx.objectStore('texts').delete(place))),
    placesOf: async (chatId) => {
      const range = chatId === undefined ? null : IDBKeyRange.bound(`${chatId}|`, `${chatId}|￿`);
      return (await request((await store('texts')).getAllKeys(range))).map(String);
    },
    async destroy() {
      const opened = database;
      database = null;
      (await opened?.catch(() => null))?.close();
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase(DECRYPTED_DB_NAME);
        req.onsuccess = req.onerror = req.onblocked = () => resolve();
      });
    },
  };
};
