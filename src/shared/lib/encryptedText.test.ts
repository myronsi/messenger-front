import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  encryptText, envelopeText, onDecryptedText, readEnvelope, resetEncryptedTextCache, setEncryptedTextProvider, type EncryptedTextProvider,
  type EnvelopeToRead,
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
      .toEqual({ kind: 'text', text: 'mine', confirmed: true, frankingKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', frankingCommitment: 'c' });
    expect(envelopeText({ chatId: 'chat', senderId: 'ben', messageId: 'm2', envelope: sent.envelope })).toEqual({ kind: 'reading' });
  });

  it('never caches or binds a read without a message id', async () => {
    const source = provider({ kind: 'text', text: 'push', confirmed: true });
    setEncryptedTextProvider(source);
    const idless = { ...read, messageId: '' };

    await expect(readEnvelope(idless)).resolves.toMatchObject({ kind: 'text', text: 'push' });
    await expect(readEnvelope(idless)).resolves.toMatchObject({ kind: 'text', text: 'push' });
    expect(envelopeText(idless)).toEqual({ kind: 'reading' });
    expect(source.read).toHaveBeenCalledTimes(2);

    await expect(readEnvelope(read)).resolves.toMatchObject({ kind: 'text', text: 'push' });
    expect(source.read).toHaveBeenCalledTimes(3);
  });

  it('fails a replay under another message id until the cache is reset', async () => {
    setEncryptedTextProvider(provider({ kind: 'text', text: 'hello', confirmed: true }));
    await readEnvelope(read);

    await expect(readEnvelope({ ...read, messageId: 'm2' })).resolves.toEqual({ kind: 'failed' });
    expect(envelopeText({ ...read, chatId: 'other' })).toEqual({ kind: 'failed' });

    resetEncryptedTextCache();
    await expect(readEnvelope({ ...read, messageId: 'm2' })).resolves.toMatchObject({ kind: 'text' });
  });

  it('hands every newly decrypted text to the listeners once', async () => {
    const seen = vi.fn();
    const stop = onDecryptedText(seen);
    const source = provider({ kind: 'text', text: 'hello', confirmed: true });
    setEncryptedTextProvider(source);
    envelopeText(read);
    await vi.waitFor(() => expect(seen).toHaveBeenCalledWith(read, 'hello'));
    envelopeText(read);
    await readEnvelope(read);
    expect(seen).toHaveBeenCalledTimes(1);
    stop();
  });

  it('reads messages asked for before the runtime started once it starts, and again when keys arrive', async () => {
    const seen = vi.fn();
    const stop = onDecryptedText(seen);
    const later = { ...read, messageId: 'm3', envelope: { ...envelope, ciphertext: 'later' } };
    expect(envelopeText(later)).toEqual({ kind: 'unavailable' });
    const source = provider({ kind: 'waiting' });
    setEncryptedTextProvider(source);
    await vi.waitFor(() => expect(source.read).toHaveBeenCalledWith(later));
    source.read.mockResolvedValue({ kind: 'text', text: 'now', confirmed: true });
    source.changed();
    await vi.waitFor(() => expect(seen).toHaveBeenCalledWith(later, 'now'));
    stop();
  });

  it('forgets the wanted messages when the runtime stops', async () => {
    envelopeText({ ...read, messageId: 'm4', envelope: { ...envelope, ciphertext: 'gone' } });
    setEncryptedTextProvider(null);
    const source = provider({ kind: 'text', text: 'x', confirmed: true });
    setEncryptedTextProvider(source);
    await Promise.resolve();
    expect(source.read).not.toHaveBeenCalled();
  });
});

