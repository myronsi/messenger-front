import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearAccountStorage } from '@/shared/auth/accountStorage';
import { envelopeText, resetEncryptedTextCache, setEncryptedTextProvider, textAt, type EncryptedTextProvider } from './encryptedText';

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'secret-ct', session_id: 's', sender_key: 'k', device_id: 'D' };
const read = { chatId: '7', senderId: '2', messageId: '100', sentAt: '', envelope };

const provider = (): EncryptedTextProvider => ({
  ownUserId: () => '1',
  encrypt: vi.fn(),
  read: vi.fn(async () => ({ kind: 'text' as const, text: 'the secret', confirmed: true })),
  subscribe: () => () => undefined,
});

const decrypted = async () => {
  setEncryptedTextProvider(provider());
  envelopeText(read);
  await vi.waitFor(() => expect(envelopeText(read)).toMatchObject({ kind: 'text', text: 'the secret' }));
  expect(textAt('7', '100')).toMatchObject({ text: 'the secret' });
};

describe('decrypted text does not outlive the session (L21)', () => {
  afterEach(() => {
    setEncryptedTextProvider(null);
    resetEncryptedTextCache();
  });

  it('forgets every decrypted text when the crypto runtime goes away', async () => {
    await decrypted();

    setEncryptedTextProvider(null);

    expect(envelopeText(read)).toEqual({ kind: 'unavailable' });
    expect(textAt('7', '100')).toBeNull();
  });

  it('forgets every decrypted text on sign-out or an account switch', async () => {
    await decrypted();
    const next = provider();
    vi.mocked(next.read).mockResolvedValue({ kind: 'waiting' });

    clearAccountStorage();
    setEncryptedTextProvider(next);

    expect(textAt('7', '100')).toBeNull();
    expect(envelopeText(read)).toEqual({ kind: 'reading' });
    await vi.waitFor(() => expect(next.read).toHaveBeenCalled());
    expect(envelopeText(read).kind).not.toBe('text');
  });
});
