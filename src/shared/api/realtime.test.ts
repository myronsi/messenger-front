import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RealtimeClient, commentRootOf, parseRealtimeEvent } from './realtime';

class Socket {
  readyState: number = WebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  send = vi.fn();
  close = vi.fn(() => { this.readyState = WebSocket.CLOSED; });
  open() { this.readyState = WebSocket.OPEN; this.onopen?.(); }
  drop(code = 1006) { this.readyState = WebSocket.CLOSED; this.onclose?.({ code }); }
  frame(value: unknown) { this.onmessage?.({ data: JSON.stringify(value) }); }
}
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

describe('one user realtime connection', () => {
  let client: RealtimeClient;
  let sockets: Socket[];
  let ticket: ReturnType<typeof vi.fn<() => Promise<string>>>;
  beforeEach(() => {
    vi.useFakeTimers();
    sockets = [];
    ticket = vi.fn(async () => 'ws://test?ticket=single-use');
    client = new RealtimeClient(ticket, () => {
      const socket = new Socket(); sockets.push(socket); return socket as unknown as WebSocket;
    });
  });
  afterEach(() => { client.stop(); vi.useRealTimers(); });

  it('shares one ticket and socket between chat list and conversation subscriptions', async () => {
    const list = vi.fn(); const chat = vi.fn();
    const releaseList = client.subscribe({ onEvent: list });
    const releaseChat = client.subscribe({ onEvent: chat });
    await flush(); sockets[0].open();
    const event = { type: 'delete', event_id: '9', chat_id: '4', data: { message_id: '8' } };
    sockets[0].frame(event);
    expect(ticket).toHaveBeenCalledOnce(); expect(sockets).toHaveLength(1);
    expect(list).toHaveBeenCalledWith(event); expect(chat).toHaveBeenCalledWith(event);
    releaseChat(); expect(sockets[0].close).not.toHaveBeenCalled();
    releaseList(); expect(sockets[0].close).toHaveBeenCalledOnce();
  });

  it('delivers typing frames and sends typing only while connected', async () => {
    const events = vi.fn(); client.subscribe({ onEvent: events });
    const typing = { type: 'typing' as const, chat_id: '4', data: { is_typing: true, action: 'typing' as const } };
    await flush();
    expect(client.sendIfOpen(typing)).toBe(false);
    sockets[0].open();
    expect(client.sendIfOpen(typing)).toBe(true);
    expect(JSON.parse(sockets[0].send.mock.calls[0][0])).toEqual(typing);
    const frame = { type: 'typing', event_id: '9', chat_id: '4', data: { user_id: '7', is_typing: true, action: 'recording_voice' } };
    sockets[0].frame(frame);
    expect(events).toHaveBeenCalledWith(frame);
  });

  it('uses a fresh ticket on reconnect and tells all subscribers to catch up', async () => {
    const opened = vi.fn(); client.subscribe({ onOpen: opened });
    await flush(); sockets[0].open(); sockets[0].drop(1012);
    expect(client.getStatus()).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(1000); sockets[1].open();
    expect(ticket).toHaveBeenCalledTimes(2); expect(opened).toHaveBeenCalledTimes(2);
    expect(opened.mock.calls.map(([open]) => open.reconnected)).toEqual([false, true]);
    expect(client.getStatus()).toBe('connected');
  });

  it('does not report a reconnect to a subscriber that joins an open socket', async () => {
    const first = vi.fn(); client.subscribe({ onOpen: first });
    await flush(); sockets[0].open();
    const late = vi.fn(); client.subscribe({ onOpen: late });
    await flush();
    expect(first).toHaveBeenCalledOnce(); expect(first).toHaveBeenCalledWith({ reconnected: false });
    expect(late).toHaveBeenCalledOnce(); expect(late).toHaveBeenCalledWith({ reconnected: false });
    expect(sockets).toHaveLength(1);
  });

  it('reports a reconnect when the first open needed retries', async () => {
    const opened = vi.fn(); client.subscribe({ onOpen: opened });
    await flush(); sockets[0].drop(1006);
    await vi.advanceTimersByTimeAsync(1000); sockets[1].open();
    expect(opened).toHaveBeenCalledWith({ reconnected: true });
  });

  it('remembers that a connection was open until the session stops', async () => {
    client.subscribe({}); await flush();
    expect(client.hasOpened()).toBe(false);
    sockets[0].drop(1006);
    expect(client.getStatus()).toBe('reconnecting'); expect(client.hasOpened()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000); sockets[1].open();
    expect(client.hasOpened()).toBe(true);
    client.stop();
    expect(client.hasOpened()).toBe(false);
  });

  it('ignores malformed and unknown events without interrupting future events', async () => {
    const event = vi.fn(); client.subscribe({ onEvent: event });
    await flush(); sockets[0].open();
    sockets[0].onmessage?.({ data: '{oops' });
    sockets[0].frame({ type: 'future-event', data: {} });
    sockets[0].frame({ type: 'message', data: { message: {} } });
    sockets[0].frame({ type: 'read', chat_id: '4', data: { user_id: '3', message_id: '2' } });
    expect(event).toHaveBeenCalledOnce();
  });

  it('stops automatically retrying terminal close codes', async () => {
    client.subscribe({}); await flush(); sockets[0].drop(4429);
    await vi.advanceTimersByTimeAsync(60_000);
    window.dispatchEvent(new Event('online')); await flush();
    expect(sockets).toHaveLength(1); expect(client.getStatus()).toBe('rejected');
  });

  it('cancels an in-flight ticket when the last subscriber leaves', async () => {
    let resolve!: (url: string) => void;
    ticket.mockReturnValue(new Promise(done => { resolve = done; }));
    const release = client.subscribe({}); release(); resolve('ws://stale'); await flush();
    expect(sockets).toHaveLength(0); expect(client.getStatus()).toBe('disconnected');
  });

  it('shows a delivery failure only for messages whose acknowledgement never arrives', async () => {
    const timeout = vi.fn(); const release = client.subscribe({ onDeliveryTimeout: timeout });
    const sender = client.sender(value => value, release);
    await flush(); sockets[0].open();
    sender.send(JSON.stringify({ type: 'message', chat_id: '4', client_temp_id: '-1', data: { content: 'ok' } }));
    sender.send(JSON.stringify({ type: 'message', chat_id: '4', client_temp_id: '-2', data: { content: 'ok' } }));
    sockets[0].frame({ type: 'ack', event_id: '8', chat_id: '4', client_temp_id: '-2', data: { message_id: '9' } });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(timeout).toHaveBeenCalledExactlyOnceWith('-1', '4');
  });

  it('allows system messages with no sender and rejects malformed message payloads', () => {
    expect(parseRealtimeEvent({ type: 'message', chat_id: '1', data: { message: { id: '9', sender: null, reactions: [] } } })).not.toBeNull();
    expect(parseRealtimeEvent({ type: 'message', chat_id: '1', data: { message: { id: '9' } } })).toBeNull();
  });

  it('accepts informational security alerts next to the password-reset notice', () => {
    expect(parseRealtimeEvent({ type: 'security_alert', event_id: '2', chat_id: null, data: { type: 'login', user_agent: 'Firefox' } })).not.toBeNull();
    expect(parseRealtimeEvent({ type: 'security_notice', event_id: '3', chat_id: null, data: { type: 'password_reset' } })).not.toBeNull();
  });

  it('passes the session-scoped e2ee_sync signal on', () => {
    const event = { type: 'e2ee_sync', event_id: '5', chat_id: null, data: {} };
    expect(parseRealtimeEvent(event)).toEqual(event);
  });

  it('passes the setup-needed signal of a switched group on', () => {
    const event = { type: 'e2ee_setup_needed', event_id: '6', chat_id: '12', data: {} };
    expect(parseRealtimeEvent(event)).toEqual(event);
  });

  it('passes channel post stats on instead of dropping them', () => {
    const event = { type: 'post_stats', event_id: '4', chat_id: '1', data: { items: [{ message_id: '9', view_count: 3, reaction_counts: [] }] } };
    expect(parseRealtimeEvent(event)).toEqual(event);
  });

  it('passes channel poll counts on instead of dropping them', () => {
    const event = { type: 'poll_counts', event_id: '5', chat_id: '1', data: { message_id: '9', version: 3, total_voters: 2, option_counts: [1, 1] } };
    expect(parseRealtimeEvent(event)).toEqual(event);
  });

  it('passes poll updates on to the open chat', () => {
    expect(parseRealtimeEvent({ type: 'poll_updated', event_id: '4', chat_id: '1', data: { message_id: '9', poll: { version: 2 } } })).not.toBeNull();
  });
});

describe('commentRootOf', () => {
  const frame = (type: string, message: Record<string, unknown>) => parseRealtimeEvent({ type, chat_id: '42', data: { message: { id: '7', reactions: [], ...message } } })!;

  it('names the post of a new or edited comment', () => {
    expect(commentRootOf(frame('message', { thread_root_id: '100' }))).toBe('100');
    expect(commentRootOf(frame('edit', { thread_root_id: '100' }))).toBe('100');
  });

  it('is null for posts and other events', () => {
    expect(commentRootOf(frame('message', { thread_root_id: null }))).toBeNull();
    expect(commentRootOf(parseRealtimeEvent({ type: 'delete', chat_id: '42', data: { message_id: '7' } })!)).toBeNull();
  });
});
