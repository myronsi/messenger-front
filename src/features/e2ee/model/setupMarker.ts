const PREFIX = 'e2ee-setup-pending:';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface SetupMarker {
  userId: string;
  pendingKeyId: string;
  storageCheck: string | null;
  startedAt: number;
}

const keyFor = (userId: string) => `${PREFIX}${userId}`;

const isMarker = (value: unknown): value is SetupMarker => {
  if (typeof value !== 'object' || value === null) return false;
  const marker = value as Record<string, unknown>;
  return typeof marker.userId === 'string' && typeof marker.pendingKeyId === 'string' && typeof marker.startedAt === 'number'
    && (marker.storageCheck === null || typeof marker.storageCheck === 'string');
};

const parse = (raw: string | null) => {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return isMarker(value) ? value : null;
  } catch {
    return null;
  }
};

const isFresh = (marker: SetupMarker, now: number) => marker.startedAt <= now && now - marker.startedAt <= MAX_AGE_MS;

const storage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

const dropStale = (store: Storage, now: number) => {
  const keys = Array.from({ length: store.length }, (_, index) => store.key(index)).filter((key): key is string => key?.startsWith(PREFIX) ?? false);
  keys.forEach((key) => {
    const marker = parse(store.getItem(key));
    if (!marker || keyFor(marker.userId) !== key || !isFresh(marker, now)) store.removeItem(key);
  });
};

export const readSetupMarker = (userId: string, now = Date.now()): SetupMarker | null => {
  const store = storage();
  if (!store) return null;
  dropStale(store, now);
  const marker = parse(store.getItem(keyFor(userId)));
  return marker?.userId === userId ? marker : null;
};

export const writeSetupMarker = (marker: SetupMarker) => {
  try {
    storage()?.setItem(keyFor(marker.userId), JSON.stringify(marker));
  } catch {
    return;
  }
};

export const clearSetupMarker = (userId: string) => {
  try {
    storage()?.removeItem(keyFor(userId));
  } catch {
    return;
  }
};
