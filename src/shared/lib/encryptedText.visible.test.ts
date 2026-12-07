import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { envelopeText, resetEncryptedTextCache, setEncryptedTextProvider, useEnvelopeText, type EnvelopeToRead } from './encryptedText';

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'd' };
const readOf = (messageId: string): EnvelopeToRead => ({ chatId: 'chat', senderId: 'ben', messageId, envelope: { ...envelope, ciphertext: `c-${messageId}` } });

afterEach(() => {
  setEncryptedTextProvider(null);
  resetEncryptedTextCache();
});

it('decrypts the messages on screen first when the runtime starts', async () => {
  const offScreen = readOf('1');
  const onScreen = readOf('2');
  envelopeText(offScreen);
  const view = renderHook(() => useEnvelopeText(onScreen));
  const read = vi.fn(async (_asked: EnvelopeToRead) => ({ kind: 'text', text: 'hi', confirmed: true }) as const);

  setEncryptedTextProvider({ ownUserId: () => 'anna', encrypt: vi.fn(), read, subscribe: () => () => undefined });

  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(read.mock.calls.map(([asked]) => asked.messageId)).toEqual(['2', '1']);
  view.unmount();
});
