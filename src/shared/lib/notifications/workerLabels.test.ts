// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const shownBody = async (data: Record<string, unknown>) => {
  const events: Record<string, (event: unknown) => void> = {};
  const storage = new Map<string, Response>();
  const showNotification = vi.fn(async (_title: string, _options: NotificationOptions) => undefined);
  runInNewContext(readFileSync('public/notification-worker.js', 'utf8'), {
    URL, Response, Date, encodeURIComponent, fetch: vi.fn(async () => new Response(null, { status: 204 })),
    caches: { open: async () => ({
      put: async (key: string, value: Response) => storage.set(key, value), match: async (key: string) => storage.get(key)?.clone(),
    }) },
    self: {
      location: { origin: 'https://chat.test' },
      registration: { showNotification, getNotifications: async () => [] },
      addEventListener: (type: string, callback: (event: unknown) => void) => { events[type] = callback; },
      clients: { openWindow: vi.fn(), matchAll: async () => [] },
    },
  });
  const dispatch = async (type: string, event: Record<string, unknown>) => {
    let pending: Promise<unknown> | undefined;
    events[type]({ ...event, waitUntil: (promise: Promise<unknown>) => { pending = promise; } });
    await pending;
  };
  await dispatch('message', { origin: 'https://chat.test', data: { type: 'notification-account', user: '1' } });
  await dispatch('push', { data: { json: () => ({ user_id: '1', chat_id: '7', message_id: '9', title: 'Mai', expires_at: Date.now() / 1000 + 300, preview: true, ...data }) } });
  return showNotification.mock.lastCall?.[1].body;
};

describe('notification worker labels for encrypted media', () => {
  it('names the kind from the cleartext content type when the body is empty', async () => {
    const encrypted = (contentType: string) => shownBody({ body: '', encrypted: true, content_type: contentType });
    expect(await encrypted('voice')).toBe('Voice message');
    expect(await encrypted('video')).toBe('Video');
    expect(await encrypted('audio')).toBe('Audio');
    expect(await encrypted('file')).toBe('File');
    expect(await encrypted('album')).toBe('Album');
  });
});

describe('notification worker setup pushes', () => {
  it('asks to set up encryption instead of showing a message line', async () => {
    expect(await shownBody({ kind: 'e2ee_setup_needed', message_id: '', title: 'Team', body: 'Mai turned on end-to-end encryption.' }))
      .toBe('This group turned on end-to-end encryption. Set up encryption to keep reading it.');
  });
});
