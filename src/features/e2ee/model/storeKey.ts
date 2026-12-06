export interface SessionRecord {
  id: string;
  wrappingKey: CryptoKey;
  iv: Uint8Array<ArrayBuffer>;
  wrapped: ArrayBuffer;
  since?: string;
  userId?: string;
}

export interface SessionRecords {
  get(id: string): Promise<SessionRecord | undefined>;
  put(record: SessionRecord): Promise<void>;
  delete(id: string): Promise<void>;
  ids(): Promise<string[]>;
}

export const STORE_KEY_BYTES = 32;

export const cryptoStoreName = (sessionId: string) => `messenger-crypto-${sessionId}`;

export const cryptoDatabaseNames = (sessionId: string) => [
  `${cryptoStoreName(sessionId)}::matrix-sdk-crypto`, `${cryptoStoreName(sessionId)}::matrix-sdk-crypto-meta`,
];

export const unwrapStoreKey = async (record: SessionRecord) => {
  const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv }, record.wrappingKey, record.wrapped));
  if (raw.length !== STORE_KEY_BYTES) throw new Error('the stored crypto store key is damaged');
  return raw;
};

const createRecord = async (id: string) => {
  const raw = crypto.getRandomValues(new Uint8Array(STORE_KEY_BYTES));
  const wrappingKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrappingKey, raw);
  return { record: { id, wrappingKey, iv, wrapped } satisfies SessionRecord, raw };
};

export const createStoreKeys = (records: SessionRecords, deleteDatabase: (name: string) => Promise<void>) => {
  const forget = async (sessionId: string) => {
    await records.delete(sessionId);
    await Promise.all(cryptoDatabaseNames(sessionId).map(deleteDatabase));
  };
  return {
    async open(sessionId: string) {
      const stored = await records.get(sessionId);
      if (stored) return { key: await unwrapStoreKey(stored), since: stored.since ?? null, fresh: false };
      await Promise.all(cryptoDatabaseNames(sessionId).map(deleteDatabase));
      const { record, raw } = await createRecord(sessionId);
      await records.put(record);
      return { key: raw, since: null, fresh: true };
    },
    async saveSince(sessionId: string, since: string) {
      const stored = await records.get(sessionId);
      if (stored) await records.put({ ...stored, since });
    },
    async saveUser(sessionId: string, userId: string) {
      const stored = await records.get(sessionId);
      if (stored && stored.userId !== userId) await records.put({ ...stored, userId });
    },
    forget,
    async forgetOthers(sessionId: string) {
      const others = (await records.ids()).filter((id) => id !== sessionId);
      await Promise.all(others.map(forget));
    },
  };
};

export type StoreKeys = ReturnType<typeof createStoreKeys>;
