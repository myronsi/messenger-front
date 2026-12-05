import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  encryptText, envelopeText, readEnvelope, resetEncryptedTextCache, setEncryptedTextProvider, type EncryptedTextProvider, type EnvelopeToRead,
} from './encryptedText';

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'cipher', session_id: 's', sender_key: 'k', device_id: 'd' };
const read: EnvelopeToRead = { chatId: 'chat', senderId: 'ben', messageId: 'm1', envelope };

const provider = (result: Awaited<ReturnType<EncryptedTextProvider['read']>>) => {
  const listeners = new Set<() => void>();
  const value = {
    ownUserId: () => 'anna',
    encrypt: vi.fn(async () => ({ envelope: { ...envelope, ciphertext: 'own' }, frankingKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', frankingCommitment: 'c' })),
    read: vi.fn(async () => result),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    changed: () => listeners.forEach((listener) => listener()),
  };
  return value;
};

describe('encrypted text registry', () => {
  afterEach(() => {
    setEncryptedTextProvider(null);
    resetEncryptedTextCache();
  });

  it('says the text is unavailable without the E2EE runtime', async () => {
    expect(envelopeText(read)).toEqual({ kind: 'unavailable' });
    await expect(encryptText({ chatId: 'chat', memberIds: ['ben'], body: 'hi' })).rejects.toThrow();
  });

  it('decrypts once and keeps the text', async () => {
    const source = provider({ kind: 'text', text: 'hello', confirmed: true });
    setEncryptedTextProvider(source);

    expect(envelopeText(read)).toEqual({ kind: 'reading' });
    await vi.waitFor(() => expect(envelopeText(read)).toEqual({ kind: 'text', text: 'hello', confirmed: true }));
    expect(source.read).toHaveBeenCalledTimes(1);
  });

  it('reads a waiting message again after new keys arrive', async () => {
    const source = provider({ kind: 'waiting' });
    setEncryptedTextProvider(source);
    await expect(readEnvelope(read)).resolves.toEqual({ kind: 'waiting' });

    source.read.mockResolvedValue({ kind: 'text', text: 'late', confirmed: true });
    source.changed();
    envelopeText(read);

    await vi.waitFor(() => expect(envelopeText(read)).toMatchObject({ kind: 'text', text: 'late' }));
  });

  it('shows its own sent text without decrypting it', async () => {
    const source = provider({ kind: 'failed' });
    setEncryptedTextProvider(source);

    const sent = await encryptText({ chatId: 'chat', memberIds: ['ben'], body: 'mine' });

    expect(sent.frankingCommitment).toBe('c');
    expect(envelopeText({ chatId: 'chat', senderId: 'anna', messageId: 'm2', envelope: sent.envelope }))
      .toEqual({ kind: 'text', text: 'mine', confirmed: true, frankingKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
    expect(envelopeText({ chatId: 'chat', senderId: 'ben', messageId: 'm2', envelope: sent.envelope })).toEqual({ kind: 'reading' });
  });
});
