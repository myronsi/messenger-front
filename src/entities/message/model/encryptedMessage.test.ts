import { afterEach, describe, expect, it } from 'vitest';
import { en } from '@/shared/lang/en';
import { resetE2eeSetupState, setE2eeSetupState } from '@/shared/lib/e2eeSetupState';
import { readEnvelope, resetEncryptedTextCache, setEncryptedTextProvider, type EnvelopeToRead } from '@/shared/lib/encryptedText';
import { encryptedEditable, encryptedNotice, encryptedPreview, envelopeOf, frankedAround, frankedOf } from './encryptedMessage';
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

describe('encrypted media messages', () => {
  const content = {
    msgtype: 'io.messenger.album', body: 'trip',
    items: ['a1', 'a2'].map((url) => ({
      msgtype: 'm.image', body: '', info: { mimetype: 'image/webp', size: 10, w: 4, h: 3, 'io.messenger.filename': `${url}.webp` },
      file: { url, key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: key(1) }, iv: 'AAAAAAAAAAAAAAAAAAAAAA', hashes: { sha256: key(2) }, v: 'v2' },
    })),
  };
  const album = message(20, {
    type: 'file',
    content: {
      file_url: '/api/v2/attachments/a1/content', file_name: '', file_type: 'application/octet-stream', file_size: 10,
      album: ['a1', 'a2'].map((id) => ({ attachment_id: id, kind: 'image', file_url: `/api/v2/attachments/${id}/content`, file_name: '', file_type: '', file_size: 10 })),
    },
  } as Partial<Message>);

  const decrypted = () => setEncryptedTextProvider({
    ownUserId: () => 'anna',
    encrypt: async () => { throw new Error('not used'); },
    read: async () => ({ kind: 'text', text: 'trip', confirmed: true, frankingKey: key(20), frankingCommitment: 'c', content }),
    subscribe: () => () => undefined,
  });

  it('reports a media message with its whole content, so the server can check the file keys', async () => {
    decrypted();
    await prime([album]);
    expect(frankedOf(album)).toEqual({ message_id: '20', content, franking_key: key(20) });
  });

  it('labels a decrypted album in previews and lets its sender edit the caption', async () => {
    decrypted();
    await prime([album]);
    const state = { kind: 'text' as const, text: 'trip', confirmed: true, content };
    expect(encryptedPreview(album, state, { photoMessage: 'Photo', albumMessage: 'Album', fileMessagePreview: 'File' } as never)).toBe('Album · trip');
    expect(encryptedEditable(album)).toBe(true);
    expect(encryptedEditable(message(21, { type: 'file' }))).toBe(false);
  });
});

describe('encrypted messages a member without setup cannot read', () => {
  afterEach(() => resetE2eeSetupState());

  it('asks to set up encryption instead of waiting for keys', () => {
    setE2eeSetupState('needed');
    expect(encryptedNotice({ kind: 'waiting' }, en)).toBe('Set up encryption to read this message');
    expect(encryptedNotice({ kind: 'unavailable' }, en)).toBe('Set up encryption to read this message');
    expect(encryptedNotice({ kind: 'failed' }, en)).toBe(en.encryptedFailed);
    expect(encryptedNotice({ kind: 'text', text: 'hi', confirmed: true }, en)).toBe('hi');
    setE2eeSetupState('done');
    expect(encryptedNotice({ kind: 'waiting' }, en)).toBe(en.encryptedWaiting);
  });
});
