import { afterEach, describe, expect, it } from 'vitest';
import { readEnvelope, resetEncryptedTextCache, setEncryptedTextProvider, type EnvelopeToRead } from '@/shared/lib/encryptedText';
import { envelopeOf, frankedAround } from './encryptedMessage';
import type { Message } from './types';

const key = (id: number) => String.fromCharCode(65 + (id % 26)).repeat(43);
const stamp = { commitment: 'c', tag: 't', key_id: 'k1' };

const message = (id: number, extra: Partial<Message> = {}): Message => ({
  id: String(id), sender: 'Ben', sender_id: 'ben', chat_id: 'chat', content: null as unknown as string, timestamp: '2026-12-05T10:00:00Z',
  type: 'message', read_by: [], franking: stamp,
  encrypted: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: `cipher-${id}`, session_id: 's', sender_key: 'k', device_id: 'd' },
  ...extra,
});

const readable = (unreadable: Set<string>) => setEncryptedTextProvider({
  ownUserId: () => 'anna',
  encrypt: async () => { throw new Error('not used'); },
  read: async (read: EnvelopeToRead) => (unreadable.has(read.messageId)
    ? { kind: 'waiting' }
    : { kind: 'text', text: `text ${read.messageId}`, confirmed: true, frankingKey: key(Number(read.messageId)), frankingCommitment: 'c' }),
  subscribe: () => () => undefined,
});

const prime = (messages: Message[]) => Promise.all(messages.map((entry) => envelopeOf(entry)).filter((read) => read !== null).map(readEnvelope));

afterEach(() => {
  setEncryptedTextProvider(null);
  resetEncryptedTextCache();
});

describe('franked messages around a report', () => {
  it('takes the reported message and up to 5 readable messages on each side whose stamp the decrypted commitment matches', async () => {
    const messages = Array.from({ length: 15 }, (_, index) => message(index + 1));
    messages[3] = message(4, { franking: { ...stamp, commitment: 'other' } });
    messages[5] = message(6, { franking: undefined });
    messages[10] = message(11, { encrypted: undefined, content: 'plain' });
    readable(new Set(['9']));
    await prime(messages);

    const ids = frankedAround(messages, '8').map((entry) => entry.message_id);

    expect(ids).toEqual(['1', '2', '3', '5', '7', '8', '10', '12', '13', '14', '15']);
    expect(frankedAround(messages, '8')[5]).toEqual({ message_id: '8', text: 'text 8', franking_key: key(8) });
  });

  it('gives nothing for a message that is not in the list', async () => {
    readable(new Set());
    expect(frankedAround([message(1)], '9')).toEqual([]);
  });
});
