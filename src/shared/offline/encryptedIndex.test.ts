import { describe, expect, it } from 'vitest';
import { deriveOfflineKeys } from './cipher';
import { measureIndexSize, syntheticTexts } from './indexSize';
import { memoryBackend } from './memoryBackend';
import { createOfflineDb, type OfflineMessage } from './offlineDb';

const serverKey = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';
type Stored = OfflineMessage & { id: string };

const encrypted = (id: string, ciphertext = `c${id}`): Stored => ({ id, content: '', encrypted: { ciphertext }, sender_id: '7' } as Stored);
const plain = (id: string, content: string): Stored => ({ id, content });

const setup = async () => {
  const backend = memoryBackend();
  const known = new Map<string, string>();
  const textOf = (_chatId: string, message: OfflineMessage) => known.get(String(message.encrypted?.ciphertext)) ?? null;
  const db = createOfflineDb(backend, await deriveOfflineKeys(serverKey), () => 1000, textOf);
  const ids = async (query: string, chatId?: string) => (await db.search<Stored>(query, chatId)).map((hit) => hit.message.id);
  return { backend, db, known, ids };
};

describe('offline index of encrypted messages', () => {
  it('leaves an encrypted message unindexed until its text is known, then finds it by prefix and inside words', async () => {
    const { db, ids } = await setup();
    await db.storeMessages('1', [encrypted('1')]);
    expect(await ids('welt')).toEqual([]);
    expect(await db.indexText('1', '1', 'c1', 'Die Weltmeisterschaft beginnt')).toBe(true);
    expect(await ids('welt')).toEqual(['1']);
    expect(await ids('meister')).toEqual(['1']);
    expect(await ids('schaft beginnt')).toEqual(['1']);
    expect((await db.search<Stored>('meister'))[0].message.decrypted_text).toBe('Die Weltmeisterschaft beginnt');
  });

  it('drops candidates whose pieces match but whose text does not', async () => {
    const { db, ids } = await setup();
    await db.storeMessages('1', [encrypted('1'), encrypted('2')]);
    await db.indexText('1', '1', 'c1', 'meist ersten teure');
    await db.indexText('1', '2', 'c2', 'Weltmeister');
    expect(await ids('eister')).toEqual(['2']);
    expect(await ids('meister')).toEqual(['2']);
  });

  it('keeps plain chats on word starts only', async () => {
    const { db, ids, backend } = await setup();
    await db.storeMessages('2', [plain('5', 'Weltmeisterschaft')]);
    expect(await ids('welt')).toEqual(['5']);
    expect(await ids('meister')).toEqual([]);
    expect((await backend.getMessage('2', '00000000000000000005'))?.tokens.every((token) => token.length === 24)).toBe(true);
  });

  it('indexes the text at once when it is already known and keeps it when the page is stored again', async () => {
    const { db, known, ids } = await setup();
    known.set('c3', 'pizza tonight');
    await db.storeMessages('1', [encrypted('3')]);
    expect(await ids('izz')).toEqual(['3']);
    known.clear();
    await db.storeMessages('1', [{ ...encrypted('3'), decrypted_text: 'forged' } as Stored]);
    expect(await ids('pizza')).toEqual(['3']);
    expect(await ids('forged')).toEqual([]);
  });

  it('re-indexes an edit and forgets a deleted message', async () => {
    const { db, ids } = await setup();
    await db.storeMessages('1', [encrypted('4')]);
    await db.indexText('1', '4', 'c4', 'first version');
    await db.updateMessage('1', encrypted('4', 'edited'));
    expect(await ids('first')).toEqual([]);
    expect(await db.indexText('1', '4', 'c4', 'first version')).toBe(false);
    await db.indexText('1', '4', 'edited', 'second version');
    expect(await ids('second')).toEqual(['4']);
    await db.updateMessage('1', { ...encrypted('4', 'edited'), is_deleted: true });
    expect(await ids('second')).toEqual([]);
    await db.removeMessages('1', ['4']);
    expect(await db.indexText('1', '4', 'edited', 'second version')).toBe(false);
  });

  it('lists encrypted messages with links in one chat, newest first', async () => {
    const { db } = await setup();
    await db.storeMessages('1', [encrypted('1'), encrypted('2'), encrypted('3')]);
    await db.storeMessages('2', [encrypted('9')]);
    await db.indexText('1', '1', 'c1', 'see https://example.com');
    await db.indexText('1', '2', 'c2', 'no link');
    await db.indexText('1', '3', 'c3', 'www.example.org later');
    await db.indexText('2', '9', 'c9', 'https://other.example');
    expect((await db.linkMessages<Stored>('1')).map((message) => message.id)).toEqual(['3', '1']);
    expect(await db.oldestId('1')).toBe('1');
  });

  it('measures the index with and without pieces', async () => {
    const texts = syntheticTexts(30);
    const [prefixes, withPieces] = [await measureIndexSize(texts, false), await measureIndexSize(texts, true)];
    expect(prefixes.messages).toBe(30);
    expect(withPieces.tokens).toBeGreaterThan(prefixes.tokens);
    expect(withPieces.indexBytes / prefixes.indexBytes).toBeLessThan(2);
  });
});
