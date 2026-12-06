import { describe, expect, it } from 'vitest';
import { createStoreKeys, cryptoDatabaseNames, unwrapStoreKey, type SessionRecord, type SessionRecords } from './storeKey';

const memoryRecords = () => {
  const rows = new Map<string, SessionRecord>();
  const records: SessionRecords = {
    get: async (id) => rows.get(id),
    put: async (record) => { rows.set(record.id, record); },
    delete: async (id) => { rows.delete(id); },
    ids: async () => [...rows.keys()],
  };
  return { rows, records };
};

const setup = () => {
  const { rows, records } = memoryRecords();
  const deleted: string[] = [];
  const keys = createStoreKeys(records, async (name) => { deleted.push(name); });
  return { rows, keys, deleted };
};

describe('crypto store key', () => {
  it('makes a random 32-byte key per session and keeps it only wrapped by a non-extractable key', async () => {
    const { rows, keys } = setup();
    const first = await keys.open('session-a');
    const other = await keys.open('session-b');

    expect(first.key).toHaveLength(32);
    expect(first.fresh).toBe(true);
    expect(Buffer.from(first.key)).not.toEqual(Buffer.from(other.key));
    const stored = rows.get('session-a')!;
    expect(stored.wrappingKey.extractable).toBe(false);
    expect(stored.wrappingKey.usages.sort()).toEqual(['decrypt', 'encrypt']);
    expect(Object.values(stored).some((value) => value instanceof Uint8Array && value.length === 32)).toBe(false);
    expect(Buffer.from(stored.wrapped).includes(Buffer.from(first.key))).toBe(false);
  });

  it('opens the same key again and remembers the sync position', async () => {
    const { keys } = setup();
    const created = await keys.open('session-a');
    const raw = Buffer.from(created.key);
    await keys.saveSince('session-a', '12.4');

    const reopened = await keys.open('session-a');

    expect(Buffer.from(reopened.key)).toEqual(raw);
    expect(reopened).toMatchObject({ since: '12.4', fresh: false });
  });

  it('names the user of the session for the service worker, and keeps the key it wraps', async () => {
    const { keys, rows } = setup();
    const created = Buffer.from((await keys.open('session-a')).key);
    await keys.saveUser('session-a', '@anna:messenger');
    await keys.saveUser('session-b', '@anna:messenger');

    expect(rows.get('session-a')?.userId).toBe('@anna:messenger');
    expect(rows.has('session-b')).toBe(false);
    expect(Buffer.from(await unwrapStoreKey(rows.get('session-a')!))).toEqual(created);
  });

  it('drops an old crypto database when the key for it is gone', async () => {
    const { keys, deleted } = setup();
    await keys.open('session-a');
    expect(deleted).toEqual(cryptoDatabaseNames('session-a'));
    deleted.length = 0;
    await keys.open('session-a');
    expect(deleted).toEqual([]);
  });

  it('forgets the key and deletes the crypto database at sign-out, and cleans up other sessions', async () => {
    const { rows, keys, deleted } = setup();
    await keys.open('session-a');
    await keys.open('session-b');
    await keys.open('session-c');
    deleted.length = 0;

    await keys.forget('session-a');
    expect(rows.has('session-a')).toBe(false);
    expect(deleted).toEqual(['messenger-crypto-session-a::matrix-sdk-crypto', 'messenger-crypto-session-a::matrix-sdk-crypto-meta']);

    await keys.forgetOthers('session-c');
    expect([...rows.keys()]).toEqual(['session-c']);
    expect(deleted).toContain('messenger-crypto-session-b::matrix-sdk-crypto');
  });
});
