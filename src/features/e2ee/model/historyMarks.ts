import type { SharedMarks } from './historySharing';

const PREFIX = 'e2ee-history-marks:';
const KEEP_MS = 60 * 24 * 60 * 60 * 1000;
const MAX_MARKS = 2_000;

type Stored = Record<string, number>;

const storage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

const read = (userId: string): Stored => {
  try {
    const value: unknown = JSON.parse(storage()?.getItem(PREFIX + userId) ?? '{}');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === 'number'));
  } catch {
    return {};
  }
};

const write = (userId: string, marks: Stored) => {
  try {
    storage()?.setItem(PREFIX + userId, JSON.stringify(marks));
  } catch {
    return;
  }
};

export const storedHistoryMarks = (ownId: () => string | null, now: () => number = Date.now): SharedMarks => ({
  has(key) {
    const userId = ownId();
    return !!userId && key in read(userId);
  },
  add(key) {
    const userId = ownId();
    if (!userId) return;
    const at = now();
    const kept = Object.entries({ ...read(userId), [key]: at })
      .filter(([, markedAt]) => at - markedAt <= KEEP_MS)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_MARKS);
    write(userId, Object.fromEntries(kept));
  },
});
