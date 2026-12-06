import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

type PushText = (data: Record<string, unknown>, account: string) => Promise<string | null>;

const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };

function worker(e2eePush?: { text: PushText }) {
  const events: Record<string, (event: unknown) => void> = {};
  const storage = new Map<string, Response>();
  const registration = { showNotification: vi.fn(async (_title: string, _options: NotificationOptions) => undefined), getNotifications: async () => [] };
  runInNewContext(readFileSync('public/notification-worker.js', 'utf8'), {
    URL, Response, Date, encodeURIComponent, fetch: vi.fn(async () => new Response(null, { status: 204 })),
    ...(e2eePush ? { importScripts: () => undefined } : {}),
    caches: { open: async () => ({
      put: async (key: string, value: Response) => storage.set(key, value),
      match: async (key: string) => storage.get(key)?.clone(),
    }) },
    self: {
      location: { origin: 'https://chat.test' }, registration, e2eePush,
      addEventListener: (type: string, callback: (event: unknown) => void) => { events[type] = callback; },
      clients: { openWindow: vi.fn(), matchAll: async () => [] },
    },
  });
  const dispatch = async (type: string, data: Record<string, unknown>) => {
    let pending: Promise<unknown> | undefined;
    events[type]({ ...data, waitUntil: (promise: Promise<unknown>) => { pending = promise; } });
    await pending;
  };
  const push = (extra = {}) => dispatch('push', { data: { json: () => ({
    user_id: '1', chat_id: '7', message_id: '9', title: 'Messenger', body: 'New message', expires_at: Date.now() / 1000 + 300, ...extra,
  }) } });
  const account = (user: string) => dispatch('message', { origin: 'https://chat.test', data: { type: 'notification-account', user } });
  return { registration, push, account };
}

describe('background notification worker for encrypted chats', () => {
  it('shows the text the crypto bundle decrypts for an encrypted push, and a label when it cannot', async () => {
    const text = vi.fn<PushText>(async (data) => (data.message_id === '9' ? 'x'.repeat(200) : null));
    const w = worker({ text }); await w.account('1');
    await w.push({ title: 'Alice', body: '', preview: true, encrypted: true, envelope, sender_id: '2', content_type: 'text' });
    expect(text).toHaveBeenCalledWith(expect.objectContaining({ message_id: '9', envelope }), '1');
    expect(w.registration.showNotification).toHaveBeenLastCalledWith('Alice', expect.objectContaining({ body: 'x'.repeat(160) }));
    await w.push({ chat_id: '8', message_id: '10', title: 'Alice', body: 'ciphertext?', preview: true, encrypted: true, envelope, sender_id: '2', content_type: 'photo' });
    expect(w.registration.showNotification).toHaveBeenLastCalledWith('Alice', expect.objectContaining({ body: 'Photo' }));
  });

  it('never decrypts with previews off and never shows the server body of an encrypted push', async () => {
    const text = vi.fn<PushText>(async () => 'secret');
    const w = worker({ text }); await w.account('1');
    await w.push({ preview: false, encrypted: true, body: '', content_type: 'text' });
    expect(text).not.toHaveBeenCalled();
    expect(w.registration.showNotification).toHaveBeenLastCalledWith('Messenger', expect.objectContaining({ body: 'New message' }));
    const without = worker(); await without.account('1');
    await without.push({ chat_id: '8', title: 'Alice', preview: true, encrypted: true, body: 'not shown', content_type: 'text' });
    expect(without.registration.showNotification).toHaveBeenLastCalledWith('Alice', expect.objectContaining({ body: 'New message' }));
  });
});
