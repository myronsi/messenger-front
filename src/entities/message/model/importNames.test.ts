import { afterEach, describe, expect, it, vi } from 'vitest';
import { envelopeText, resetEncryptedTextCache, setEncryptedTextProvider, type EncryptedTextProvider } from '@/shared/lib/encryptedText';
import { IMPORT_HEADER_MSGTYPE, importHeaderContent, readImportHeader } from '@/shared/lib/importHeader';
import { importedSenderName } from './importedMessages';
import { forgetImportNames, importNameOf, rememberImportNames } from './importNames';
import type { Message } from './types';

const KEY = 'k5Qm2ZrT0aBcDeFgHiJkLm';
const OTHER = 'Zz9y8X7w6V5u4T3s2R1q0P';

const imported = (sender: string, key = KEY) => ({
  sender_id: sender,
  import: { import_id: '9', source: 'telegram', original_at: '2019-03-12T14:05:00Z', sender_key: key, sender_state: 'unconfirmed' },
}) as unknown as Pick<Message, 'import' | 'sender_id'>;

afterEach(() => {
  forgetImportNames();
  setEncryptedTextProvider(null);
  resetEncryptedTextCache();
});

describe('names of an encrypted import', () => {
  it('shows the name from the header for an unconfirmed sender, and only for messages of the importer', () => {
    rememberImportNames('9', '1', { [KEY]: 'Anna' });
    expect(importNameOf('9', KEY, '1')).toBe('Anna');
    expect(importedSenderName(imported('1'))).toBe('Anna');
    expect(importedSenderName(imported('2'))).toBe('?');
    expect(importedSenderName(imported('1', OTHER))).toBe('?');
    expect(importNameOf('10', KEY, '1')).toBeNull();
  });

  it('reads only well-formed headers', () => {
    const header = importHeaderContent({ importId: '9', senders: { [KEY]: 'Anna' } }, 'People: Anna');
    expect(readImportHeader(header)).toEqual({ importId: '9', senders: { [KEY]: 'Anna' } });
    expect(readImportHeader({ ...header, msgtype: 'm.text' })).toBeNull();
    expect(readImportHeader({ ...header, senders: { 'bad key!': 'Anna' } })).toBeNull();
    expect(readImportHeader({ ...header, senders: { [KEY]: 7 } })).toBeNull();
    expect(readImportHeader({ msgtype: IMPORT_HEADER_MSGTYPE, import_id: 9, senders: { [KEY]: 'Anna' } })).toBeNull();
  });

  it('learns the names when the header envelope is decrypted', async () => {
    const provider: EncryptedTextProvider = {
      ownUserId: () => '2',
      encrypt: vi.fn(),
      read: vi.fn(async () => ({
        kind: 'text' as const, text: 'People: Anna', confirmed: true, header: importHeaderContent({ importId: '9', senders: { [KEY]: 'Anna' } }, 'People: Anna'),
      })),
      subscribe: () => () => undefined,
    };
    setEncryptedTextProvider(provider);
    const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'HEADER', session_id: 'S', sender_key: 'K', device_id: 'D' };
    envelopeText({ chatId: '7', senderId: '1', messageId: 'm0', envelope });
    await vi.waitFor(() => expect(importNameOf('9', KEY, '1')).toBe('Anna'));
    expect(importedSenderName(imported('1'))).toBe('Anna');
  });
});
