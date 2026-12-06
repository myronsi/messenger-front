import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { authFetch } from '@/shared/auth/session';
import { loadNotifications, resetNotifications } from './api';
import { alertIncomingMessage, clearMessageAlerts } from './alerts';
import { notifyMessageFrame } from './frames';
import { routeNotificationChats } from './openChat';
import { resetEncryptedTextCache, setEncryptedTextProvider } from '@/shared/lib/encryptedText';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(() => 'notification-toast'), { dismiss: vi.fn() }) }));
vi.mock('@/shared/auth/session', () => ({ authFetch: vi.fn() }));
let sequence = 0;
const incoming = () => ({ chatId: '7', messageId: String(++sequence), senderId: '2', title: 'Alice', body: 'Secret', timestamp: new Date().toISOString() });
const settings = (extra = {}) => ({
  preferences: { enabled: true, sound: false, previews: false }, mutes: [], web_push: true, vapid_public_key: '', ...extra,
});
async function configure(data = settings()) {
  vi.mocked(authFetch).mockResolvedValue(new Response(JSON.stringify(data), { status: 200 }));
  await loadNotifications();
}
beforeEach(async () => {
  clearMessageAlerts();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  vi.clearAllMocks(); localStorage.clear(); resetNotifications('1');
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  await configure();
});
describe('incoming message alerts', () => {
  it('hides private content by default and deduplicates replay', () => {
    const message = incoming(); alertIncomingMessage(message); alertIncomingMessage(message);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(toast).mock.calls)).not.toContain('Secret');
    expect(JSON.stringify(vi.mocked(toast).mock.calls)).not.toContain('Alice');
  });
  it('suppresses own messages, the focused conversation, stale messages, and background tabs', () => {
    alertIncomingMessage({ ...incoming(), senderId: '1' });
    alertIncomingMessage(incoming(), '7');
    alertIncomingMessage({ ...incoming(), timestamp: new Date(Date.now() - 120_000).toISOString() });
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    alertIncomingMessage(incoming());
    expect(toast).not.toHaveBeenCalled();
  });
  it('stays quiet for the open conversation even when the window has no keyboard focus', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    alertIncomingMessage(incoming(), '7');
    expect(toast).not.toHaveBeenCalled();
    alertIncomingMessage(incoming(), '8');
    expect(toast).toHaveBeenCalledTimes(1);
  });
  it('respects global disable and timed chat mutes', async () => {
    await configure(settings({ preferences: { enabled: false } })); alertIncomingMessage(incoming());
    await configure(settings({ mutes: [{ chat_id: '7', until: new Date(Date.now() + 3600_000).toISOString() }] }));
    alertIncomingMessage(incoming()); expect(toast).not.toHaveBeenCalled();
  });
  it('reads real Go message envelopes and ignores non-message events', async () => {
    await configure(settings({ preferences: { enabled: true, previews: true, sound: false } }));
    const message = incoming();
    notifyMessageFrame({ type: 'read', chat_id: '7', data: {} });
    notifyMessageFrame({ type: 'message', chat_id: '7', data: { message: {
      id: message.messageId, sender: { id: '2', display_name: 'Alice' }, content: 'Secret', created_at: message.timestamp,
    } } });
    expect(toast).toHaveBeenCalledWith('Alice', expect.objectContaining({ description: 'Secret' }));
  });
  it('discards settings fetched for the account that just signed out', async () => {
    let finish!: (response: Response) => void;
    vi.mocked(authFetch).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const request = loadNotifications(); resetNotifications('3');
    finish(new Response(JSON.stringify(settings()))); await request;
    alertIncomingMessage(incoming()); expect(toast).not.toHaveBeenCalled();
  });
  it('drops a queued Web Lock callback after logout or account switch', async () => {
    const callbacks: Array<() => void> = [];
    Object.defineProperty(navigator, 'locks', { configurable: true, value: {
      request: (_name: string, callback: () => void) => { callbacks.push(callback); return Promise.resolve(); },
    } });
    await configure(settings({ preferences: { enabled: true, previews: true } }));
    alertIncomingMessage(incoming());
    clearMessageAlerts(); resetNotifications('3'); await configure(); callbacks[0]();
    expect(toast).not.toHaveBeenCalled();
  });
  it('uses current preview preferences when a queued alert finally receives the lock', async () => {
    let show!: () => void;
    Object.defineProperty(navigator, 'locks', { configurable: true, value: {
      request: (_name: string, callback: () => void) => { show = callback; return Promise.resolve(); },
    } });
    await configure(settings({ preferences: { enabled: true, previews: true } })); alertIncomingMessage(incoming());
    await configure(); show();
    expect(toast).toHaveBeenCalledWith('Messenger', expect.anything());
    expect(JSON.stringify(vi.mocked(toast).mock.calls)).not.toContain('Secret');
  });
  it('does not publish an older refresh over newer settings for the same account', async () => {
    let finish!: (response: Response) => void;
    vi.mocked(authFetch).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const older = loadNotifications(); await configure();
    finish(new Response(JSON.stringify(settings({ preferences: { enabled: true, previews: true } })))); await older;
    alertIncomingMessage(incoming()); expect(toast).toHaveBeenCalledWith('Messenger', expect.anything());
  });
  it('opens the chat from the toast through the in-app router', () => {
    const navigate = vi.fn();
    const stop = routeNotificationChats(navigate);
    alertIncomingMessage(incoming(), '8');
    const options = (vi.mocked(toast).mock.lastCall as unknown[] | undefined)?.[1] as { action: { onClick: () => void } };
    options.action.onClick();
    stop();
    expect(navigate).toHaveBeenCalledWith('/chat/7?notification=1');
  });
  it('dismisses displayed notification toasts on runtime cleanup', () => {
    alertIncomingMessage(incoming()); clearMessageAlerts(); expect(toast.dismiss).toHaveBeenCalledWith('notification-toast');
  });
  it('names attachments in the app language instead of English placeholders', async () => {
    localStorage.setItem('language', 'ru');
    await configure(settings({ preferences: { enabled: true, previews: true, sound: false } }));
    const frame = (id: string, message: Record<string, unknown>) => notifyMessageFrame({ type: 'message', chat_id: '7', data: { message: {
      id, sender: { id: '2', display_name: 'Alice' }, created_at: new Date().toISOString(), ...message,
    } } });
    frame('901', { type: 'file', content: null, attachment: { kind: 'image' } });
    frame('902', { type: 'voice', content: null, attachment: { kind: 'voice' } });
    frame('903', { type: 'sticker', content: '😀', sticker: { id: '1' } });
    frame('904', { type: 'file', content: 'Look', attachment: { kind: 'video' } });
    const descriptions = vi.mocked(toast).mock.calls.map((call) => (call[1] as { description: string }).description);
    expect(descriptions).toEqual(['Фото', 'Голосовое сообщение', '😀 Стикер', 'Look']);
  });
  it('shows the decrypted text of an encrypted frame only when the frame names its message', async () => {
    await configure(settings({ preferences: { enabled: true, previews: true, sound: false } }));
    const read = vi.fn(async () => ({ kind: 'text' as const, text: 'Secret plan', confirmed: true }));
    setEncryptedTextProvider({ ownUserId: () => '1', encrypt: async () => { throw new Error('unused'); }, read, subscribe: () => () => undefined });
    const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };
    const frame = (id: string | undefined) => notifyMessageFrame({ type: 'message', chat_id: '7', data: { message: {
      id, sender: { id: '2', display_name: 'Alice' }, created_at: new Date().toISOString(), content: null, encrypted: envelope,
    } } });
    try {
      await frame(undefined);
      expect(read).not.toHaveBeenCalled();
      await frame('905');
      const descriptions = vi.mocked(toast).mock.calls.map((call) => (call[1] as { description: string }).description);
      expect(descriptions.filter((text) => text.includes('Secret plan'))).toHaveLength(1);
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      setEncryptedTextProvider(null);
      resetEncryptedTextCache();
    }
  });
  it('still alerts when the device clock runs ahead of the server', () => {
    const ahead = (offset: number) => ({ ...incoming(), timestamp: new Date(Date.now() - 5 * 60_000 - offset).toISOString(), live: true });
    alertIncomingMessage(ahead(0));
    alertIncomingMessage(ahead(1000));
    alertIncomingMessage({ ...ahead(0), timestamp: new Date(Date.now() - 10 * 60_000).toISOString() });
    expect(toast).toHaveBeenCalledTimes(2);
  });
  it('suppresses replayed messages that contain a read receipt for the current account', () => {
    const message = incoming();
    notifyMessageFrame({ type: 'message', chat_id: '7', data: { message: {
      id: message.messageId, sender: { id: '2' }, content: 'Secret', created_at: message.timestamp, read_by: [{ user_id: '1' }],
    } } });
    expect(toast).not.toHaveBeenCalled();
  });
});
