import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetEncryptedTextCache, setEncryptedTextProvider, type EncryptedTextProvider } from '@/shared/lib/encryptedText';
import { resetNotifications } from '@/shared/lib/notifications/api';
import { answerPushDecryption } from './answerPushes';
import { PUSH_DECRYPT_MESSAGE } from './pushText';

const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };
const push = { account: '1', chatId: '7', messageId: '901', senderId: '2', envelope };

const page = () => {
  let listener: ((event: MessageEvent<unknown>) => void) | null = null;
  const container = {
    addEventListener: vi.fn((_type: string, next: (event: MessageEvent<unknown>) => void) => { listener = next; }),
    removeEventListener: vi.fn(() => { listener = null; }),
  } as unknown as ServiceWorkerContainer;
  const stop = answerPushDecryption(container);
  const ask = (data: unknown) => new Promise<unknown>((resolve) => {
    listener?.({ data, ports: [{ postMessage: resolve }] } as unknown as MessageEvent<unknown>);
  });
  return { stop, ask, container };
};

const provider = (read: EncryptedTextProvider['read']) => setEncryptedTextProvider({
  ownUserId: () => '1', encrypt: async () => { throw new Error('unused'); }, read, subscribe: () => () => undefined,
});

afterEach(() => {
  setEncryptedTextProvider(null);
  resetEncryptedTextCache();
});

describe('page answers to the service worker', () => {
  it('decrypts the push through the text cache under its chat and message id', async () => {
    resetNotifications('1');
    const read = vi.fn(async () => ({ kind: 'text' as const, text: 'hello', confirmed: true }));
    provider(read);
    const { ask, stop, container } = page();

    expect(await ask({ type: PUSH_DECRYPT_MESSAGE, push })).toEqual({ text: 'hello' });
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ chatId: '7', messageId: '901', senderId: '2', envelope }));
    stop();
    expect(container.removeEventListener).toHaveBeenCalled();
  });

  it('answers with the question for an encrypted poll', async () => {
    resetNotifications('1');
    provider(async () => ({ kind: 'text', text: '📊 Lunch?', confirmed: true, content: { msgtype: 'io.messenger.poll', body: '📊 Lunch?', question: 'Lunch?' } }));
    const { ask } = page();

    expect(await ask({ type: PUSH_DECRYPT_MESSAGE, push: { ...push, messageId: '904' } })).toEqual({ text: '📊 Lunch?' });
  });

  it('answers without text for another account, a missing id, media or a replayed envelope', async () => {
    resetNotifications('1');
    provider(async ({ messageId }) => (messageId === '903'
      ? { kind: 'text', text: 'photo caption', confirmed: true, content: { msgtype: 'm.image' } }
      : { kind: 'text', text: 'hello', confirmed: true }));
    const { ask } = page();

    expect(await ask({ type: PUSH_DECRYPT_MESSAGE, push: { ...push, account: '2' } })).toEqual({ text: null });
    expect(await ask({ type: PUSH_DECRYPT_MESSAGE, push: { ...push, messageId: '' } })).toEqual({ text: null });
    expect(await ask({ type: PUSH_DECRYPT_MESSAGE, push: { ...push, messageId: '903', envelope: { ...envelope, ciphertext: 'm' } } })).toEqual({ text: null });
    expect(await ask({ type: PUSH_DECRYPT_MESSAGE, push })).toEqual({ text: 'hello' });
    expect(await ask({ type: PUSH_DECRYPT_MESSAGE, push: { ...push, messageId: '902' } })).toEqual({ text: null });
  });
});
