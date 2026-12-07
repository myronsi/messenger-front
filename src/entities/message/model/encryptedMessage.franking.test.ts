import { afterEach, describe, expect, it } from 'vitest';
import { POLL_MSGTYPE } from '@/shared/e2eePolls';
import { canonicalJson } from '@/shared/lib/canonicalJson';
import { IMPORT_HEADER_MSGTYPE } from '@/shared/lib/importHeader';
import { readEnvelope, resetEncryptedTextCache, setEncryptedTextProvider, type EnvelopeToRead } from '@/shared/lib/encryptedText';
import { frankedAround, frankedOf } from './encryptedMessage';
import { contactContent, locationContent, stickerContent } from './sealedContent';
import type { Message } from './types';

const bytesToBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/=+$/, '');
const base64ToBytes = (value: string) => Uint8Array.from(atob(value.padEnd(Math.ceil(value.length / 4) * 4, '=')), (char) => char.charCodeAt(0));

const hmac = async (key: string, text: string) => {
  const imported = await crypto.subtle.importKey('raw', base64ToBytes(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return bytesToBase64(new Uint8Array(await crypto.subtle.sign('HMAC', imported, new TextEncoder().encode(text))));
};

const frankingKey = (id: number) => bytesToBase64(new Uint8Array(32).fill(id));

const sealed: Record<string, Record<string, unknown>> = {
  1: { msgtype: 'm.text', body: 'before' },
  2: { msgtype: POLL_MSGTYPE, body: 'Lunch?', question: 'Lunch?', options: [{ id: 'a', text: 'Pizza' }, { id: 'b', text: 'Soup' }], multiple: false },
  3: stickerContent({ id: '42', pack_id: '7', emoji: '🐱' }),
  4: locationContent({ latitude: 52.520008, longitude: 13.404954, accuracy_m: 25, title: 'Café' }),
  5: contactContent('1234567890'),
  6: { msgtype: IMPORT_HEADER_MSGTYPE, body: 'Imported chat', senders: { s1: 'Ben' } },
  7: { msgtype: 'm.text', body: 'after' },
};

const committed = (content: Record<string, unknown>) => (content.msgtype === 'm.text' ? String(content.body) : canonicalJson(content));

const message = async (id: number): Promise<Message> => ({
  id: String(id), sender: 'Ben', sender_id: 'ben', chat_id: 'chat', content: null as unknown as string, timestamp: '2026-12-06T10:00:00Z',
  type: 'message', read_by: [],
  franking: { commitment: await hmac(frankingKey(id), committed(sealed[id])), tag: 't', key_id: 'k1' },
  encrypted: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: `cipher-${id}`, session_id: 's', sender_key: 'k', device_id: 'd' },
});

const decrypting = () => setEncryptedTextProvider({
  ownUserId: () => 'anna',
  encrypt: async () => { throw new Error('not used'); },
  read: async (read: EnvelopeToRead) => {
    const id = Number(read.messageId);
    const content = sealed[id];
    const franking = { frankingKey: frankingKey(id), frankingCommitment: await hmac(frankingKey(id), committed(content)) };
    const text = String(content.body);
    if (content.msgtype === 'm.text') return { kind: 'text', text, confirmed: true, ...franking };
    if (content.msgtype === IMPORT_HEADER_MSGTYPE) return { kind: 'text', text, confirmed: true, header: content, ...franking };
    return { kind: 'text', text, confirmed: true, content, ...franking };
  },
  subscribe: () => () => undefined,
});

afterEach(() => {
  setEncryptedTextProvider(null);
  resetEncryptedTextCache();
});

describe('franked sealed messages in a report', () => {
  it('sends the whole content of polls, stickers, locations, contacts and import headers, so the server can check each commitment', async () => {
    decrypting();
    const messages = await Promise.all(Object.keys(sealed).map((id) => message(Number(id))));
    await Promise.all(messages.map((entry) => readEnvelope({
      chatId: 'chat', senderId: 'ben', messageId: String(entry.id), sentAt: entry.timestamp, envelope: entry.encrypted!,
    })));

    const body = frankedAround(messages, '4');

    expect(body.map((entry) => entry.message_id)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(body[0]).toEqual({ message_id: '1', text: 'before', franking_key: frankingKey(1) });
    for (const id of [2, 3, 4, 5, 6]) {
      expect(body[id - 1]).toEqual({ message_id: String(id), content: sealed[id], franking_key: frankingKey(id) });
    }
    for (const [index, entry] of body.entries()) {
      const checked = entry.content ? canonicalJson(entry.content) : entry.text ?? '';
      expect(await hmac(entry.franking_key, checked)).toBe(messages[index].franking?.commitment);
    }
    expect(JSON.parse(JSON.stringify(body))).toEqual(body);
    expect(frankedOf(messages[3])?.content).toMatchObject({ lat: 52.520008, lon: 13.404954, accuracy_m: 25, title: 'Café' });
  });
});
